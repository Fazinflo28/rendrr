// Frames on the timeline's V1 clips, like Premiere's and CapCut's filmstrips: each clip shows its own footage, a frame
// every tile, drawn in the browser from the preview copy the editor already plays (no server work, any video). Frames
// are grabbed by one hidden video per source, in the order they are asked for, only for clips on screen, and kept
// (by source, half second and turn) for the session. A clip turned in the edit (set_rotation) shows its frames turned
// the same way, as it plays.
import { useEffect, useRef, useState, html } from "./ui";

const TILE_H = 54, TILE_W = 96; // what a frame is drawn at (the clip shows it scaled to its own height)
const cache = new Map(); // url -> Map(key -> dataURL)
const grabbers = new Map(); // url -> { video, queue, busy }
const waiters = new Map(); // url|key -> [resolve]

const keyOf = (t) => Math.round(t * 2) / 2; // half-second steps: neighbouring tiles and zoom levels share frames
const slot = (t, rot = 0) => `${keyOf(t)}@${rot || 0}`; // a frame's place in the cache: its time and its turn

function grabberFor(url) {
  let g = grabbers.get(url);
  if (g) return g;
  const video = document.createElement("video");
  // Only what each frame needs is fetched (seeks read byte ranges): "auto" downloaded the whole preview copy a second
  // time, beside the player's own, as the editor opened.
  Object.assign(video, { crossOrigin: "anonymous", muted: true, preload: "metadata", playsInline: true, src: url });
  const canvas = document.createElement("canvas"); canvas.width = TILE_W; canvas.height = TILE_H;
  g = { video, canvas, queue: [], busy: false, failed: false };
  video.addEventListener("error", () => { g.failed = true; for (const k of g.queue) settle(url, k, null); g.queue = []; });
  grabbers.set(url, g);
  return g;
}

function settle(url, k, data) {
  const id = url + "|" + k, list = waiters.get(id) || [];
  waiters.delete(id);
  for (const r of list) r(data);
}

// Speed (Dec 1): the player comes first. Frames are grabbed only while the picture on screen has loaded and is not
// playing, so the filmstrip's seeks never take the network or the decoder from the first frame or from playback.
// A seek on the page (the playhead moved, a scrub) holds the filmstrip off a moment too, so its seeks never queue in
// front of the one the user is waiting on. Media events do not bubble; a capturing listener still hears them.
let lastSeek = 0;
if (typeof document !== "undefined") document.addEventListener("seeking", () => { lastSeek = performance.now(); }, true);
const playerBusy = () => {
  if (typeof document === "undefined") return false;
  if (performance.now() - lastSeek < 1500) return true;
  for (const v of document.querySelectorAll("video[data-on='1']")) if ((!v.paused || v.readyState < 2) && getComputedStyle(v).visibility === "visible") return true;
  return false;
};
const idle = () => new Promise((r) => {
  const go = () => (typeof requestIdleCallback === "function" ? requestIdleCallback(() => r(), { timeout: 500 }) : setTimeout(r, 0));
  const wait = (n) => (playerBusy() && n < 200 ? setTimeout(() => wait(n + 1), 300) : go()); // gives up waiting after a minute
  wait(0);
});

async function pump(url) {
  const g = grabberFor(url);
  if (g.busy || g.failed) return;
  g.busy = true;
  while (g.queue.length) {
    const k = g.queue.shift();
    if (cache.get(url)?.has(k)) { settle(url, k, cache.get(url).get(k)); continue; }
    await idle();
    const [at, rotS] = k.split("@"), t = Number(at), rot = Number(rotS) || 0;
    const data = await new Promise((resolve) => {
      const v = g.video, done = () => { v.removeEventListener("seeked", onSeek); clearTimeout(timer); };
      const onSeek = () => {
        done();
        try {
          // Turned as the clip is (clockwise), then cover-fitted to the tile.
          const c = g.canvas.getContext("2d"), vw = v.videoWidth || 16, vh = v.videoHeight || 9, side = rot === 90 || rot === 270;
          const s = Math.max(TILE_W / (side ? vh : vw), TILE_H / (side ? vw : vh));
          c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, TILE_W, TILE_H);
          c.translate(TILE_W / 2, TILE_H / 2); c.rotate((rot * Math.PI) / 180);
          c.drawImage(v, (-vw * s) / 2, (-vh * s) / 2, vw * s, vh * s);
          c.setTransform(1, 0, 0, 1, 0, 0);
          resolve(g.canvas.toDataURL("image/jpeg", 0.7));
        } catch { resolve(null); } // a source without CORS taints the canvas: no frames, the clip stays plain
      };
      const timer = setTimeout(() => { done(); resolve(null); }, 4000);
      v.addEventListener("seeked", onSeek);
      const go = () => { try { v.currentTime = Math.min(Math.max(0, t), Math.max(0, (v.duration || t + 1) - 0.05)); } catch { done(); resolve(null); } };
      if (v.readyState >= 1) go(); else v.addEventListener("loadedmetadata", go, { once: true });
    });
    if (!cache.has(url)) cache.set(url, new Map());
    if (data) cache.get(url).set(k, data);
    settle(url, k, data);
  }
  g.busy = false;
}

/** The frame of `url` at `t` seconds, turned `rot` degrees clockwise (a data URL), or null when it cannot be drawn. */
export function frameAt(url, t, rot = 0) {
  const k = slot(t, rot), have = cache.get(url)?.get(k);
  if (have) return Promise.resolve(have);
  return new Promise((resolve) => {
    const id = url + "|" + k;
    if (!waiters.has(id)) { waiters.set(id, []); grabberFor(url).queue.push(k); }
    waiters.get(id).push(resolve);
    pump(url);
  });
}

/** A V1 clip's frames: tiles across its width, each the footage at its place in the clip. Draws only once on screen. */
export function Filmstrip({ url, from, to, width, height = 26, rotate = 0 }) {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  const [frames, setFrames] = useState({});
  const tileW = Math.round((height * 16) / 9);
  const n = url && width > 6 ? Math.min(80, Math.max(1, Math.ceil(width / tileW))) : 0;
  const times = Array.from({ length: n }, (_, i) => from + ((i + 0.5) / n) * Math.max(0, to - from));
  useEffect(() => {
    if (!ref.current || seen) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: "200px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen]);
  useEffect(() => {
    if (!seen || !n) return;
    let live = true;
    for (const t of times) frameAt(url, t, rotate).then((d) => { if (live && d) setFrames((f) => (f[slot(t, rotate)] ? f : { ...f, [slot(t, rotate)]: d })); });
    return () => { live = false; };
  }, [seen, url, from, to, n, rotate]);
  return html`<span class="strip" ref=${ref} aria-hidden="true" data-turn=${rotate || 0}>${times.map((t, i) => { const d = frames[slot(t, rotate)]; return html`<i key=${i} style=${{ width: tileW + "px", backgroundImage: d ? `url(${d})` : "none" }} />`; })}</span>`;
}
