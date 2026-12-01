/* ===================== community: shared pieces ===================== */
// Used by the feed, chat, Creators, Academy and profile pages (community.js, chat.js, profile.js).
// All user text goes through htm, which escapes it; #tags and @mentions become links here without any raw HTML.
import { useState, useEffect, useRef, html, Icon, useNav, useApp, useToast } from "./ui";
import { StyleVideo } from "./screens";
import { api } from "./api";

/** 1234 -> "1.2K", 1200000 -> "1.2M". */
export const fmtK = (n) => { const v = Number(n) || 0; if (v >= 1e6) return (v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace(/\.0$/, "") + "M"; if (v >= 1e3) return (v / 1e3).toFixed(v >= 1e4 ? 0 : 1).replace(/\.0$/, "") + "K"; return String(v); };
/** "now", "5m", "3h", "2d", then a short date. */
export const ago = (t) => {
  const s = Math.max(0, (Date.now() - (Number(t) || 0)) / 1000);
  if (s < 60) return "now"; if (s < 3600) return Math.floor(s / 60) + "m"; if (s < 86400) return Math.floor(s / 3600) + "h"; if (s < 7 * 86400) return Math.floor(s / 86400) + "d";
  return new Date(t).toLocaleDateString([], { month: "short", day: "numeric" });
};
/** A clock time for chat: "Today at 9:40 AM", "Yesterday at 6:02 PM" or a date. */
export const chatTime = (t) => {
  const d = new Date(t), today = new Date(); const y = new Date(); y.setDate(today.getDate() - 1);
  const clock = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === today.toDateString()) return "Today at " + clock;
  if (d.toDateString() === y.toDateString()) return "Yesterday at " + clock;
  return d.toLocaleDateString([], { month: "short", day: "numeric" }) + " at " + clock;
};
export const initialsOf = (u) => (u?.name || u?.handle || "?").split(/[\s_]+/).filter(Boolean).map((x) => x[0]).slice(0, 2).join("").toUpperCase();
const hash = (s) => { let h = 0; for (const c of String(s || "")) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const AV_BG = ["var(--g-lime-card)", "var(--g-purple-card)", "linear-gradient(165deg,#9ee7ff,#2f8cff 55%,#123e7a)", "linear-gradient(165deg,#a8f5e6,#1fc8b4 55%,#0b4d45)", "linear-gradient(165deg,#ffd8a8,#e0913a 55%,#5a3510)"];
/** A soft linear wash picked from a name (covers, tiles without a picture). Never a radial blotch. */
export const washOf = (s) => ["linear-gradient(135deg,#2a3550,#101218)", "linear-gradient(135deg,#3b2a52,#121016)", "linear-gradient(135deg,#1f4740,#0e1514)", "linear-gradient(135deg,#4a3a20,#15120d)", "linear-gradient(135deg,#4a2626,#150f0f)", "linear-gradient(135deg,#25304a,#0f1116)"][hash(s) % 6];

/** Someone's picture, or their initials on a colour picked from their handle. */
export function Avatar({ user, size = 40, ring = false, className = "" }) {
  const u = user || {};
  const style = { width: size + "px", height: size + "px", fontSize: Math.max(9, Math.round(size * 0.34)) + "px", background: u.photo ? "var(--surface-2)" : AV_BG[hash(u.handle || u.name) % AV_BG.length] };
  return html`<span class=${"cm-av" + (ring ? " ring" : "") + (className ? " " + className : "")} style=${style} aria-hidden="true">${u.photo ? html`<img src=${u.photo} alt="" loading="lazy" />` : initialsOf(u)}</span>`;
}
export const Verified = ({ on, size = 15 }) => (on ? html`<span class="cm-vf" title="Verified" aria-label="Verified"><${Icon} name="verified" size=${size} /></span>` : null);

/** Text with #tags and @mentions as links. Mentions open the profile; tags call onTag (the feed filters by it). */
export function RichText({ text, onTag, mentions }) {
  const { go } = useNav();
  const s = String(text || "");
  const out = []; let last = 0; let k = 0;
  // A tag or mention starts the text or follows a character that is not part of a word, an email or a link.
  const re = /(^|[^\p{L}\p{N}_@./&#])([#@])([\p{L}\p{N}_]{1,50})/gu;
  for (const m of s.matchAll(re)) {
    const start = m.index + m[1].length;
    const word = m[3];
    const isTag = m[2] === "#";
    if (isTag && /^\d+$/.test(word)) continue; // "#1" is a number
    const handle = word.toLowerCase();
    if (!isTag && (!/^[a-z0-9_]{3,24}$/.test(handle) || (mentions && mentions.length && !mentions.includes(handle)))) continue;
    if (start > last) out.push(s.slice(last, start));
    if (isTag) out.push(html`<a key=${k++} class="cm-tag" href=${"/feed?tag=" + encodeURIComponent(word.toLowerCase())} onClick=${(e) => { e.preventDefault(); e.stopPropagation(); onTag ? onTag(word.toLowerCase()) : go("/feed"); }}>#${word}</a>`);
    else out.push(html`<a key=${k++} class="cm-at" href=${"/u/" + handle} onClick=${(e) => { e.preventDefault(); e.stopPropagation(); go("/u/" + handle); }}>@${word}</a>`);
    last = start + 1 + word.length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

/** Follow / Following. Logged out: asks to log in first. onChange gets { following, followers }. */
export function FollowBtn({ user, on, onChange, size = "sm", className = "", id }) {
  const { requireUser } = useApp(); const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!user || user.isMe) return null;
  const click = (e) => {
    e.stopPropagation();
    requireUser(async () => {
      if (busy) return; setBusy(true);
      const want = !on;
      onChange?.({ following: want, followers: (user.followers || 0) + (want ? 1 : -1) });
      try { const r = await api.setFollow(user.handle, want); onChange?.(r); if (want) toast("Following @" + user.handle, { icon: "check", tone: "brand" }); }
      catch (er) { onChange?.({ following: !want, followers: user.followers || 0 }); toast(er.message); }
      finally { setBusy(false); }
    });
  };
  return html`<button type="button" id=${id} class=${"cm-fol " + size + (on ? " on" : "") + (className ? " " + className : "")} aria-pressed=${!!on} data-follow=${user.handle} disabled=${busy} onClick=${click}>${on ? "Following" : html`<${Icon} name="plus" size="15" />Follow`}</button>`;
}

/** A video that plays muted while it is on screen (no play button anywhere in Rendrr). The speaker button turns sound on. */
export function InViewVideo({ src, poster, ori = "horizontal", className = "", sound = true }) {
  const ref = useRef(null); const [muted, setMuted] = useState(true); const [bad, setBad] = useState(!src);
  useEffect(() => {
    const v = ref.current; if (!v || bad || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting && e.intersectionRatio >= 0.5) v.play().catch(() => {}); else v.pause(); }, { threshold: [0, 0.5, 1] });
    io.observe(v); return () => io.disconnect();
  }, [src, bad]);
  const ar = ori === "vertical" ? "9 / 16" : ori === "auto" ? undefined : "16 / 9";
  if (bad) return html`<div class=${"cm-vid " + ori + " " + className} style=${{ aspectRatio: ar }}>${poster ? html`<img src=${poster} alt="" loading="lazy" />` : html`<i class="cm-vid-blank" />`}</div>`;
  return html`<div class=${"cm-vid " + ori + " " + className} style=${{ aspectRatio: ar }}>
    <video ref=${ref} src=${src} poster=${poster || undefined} muted=${muted} loop playsInline preload="metadata" onError=${() => setBad(true)} onClick=${(e) => { const v = e.currentTarget; if (v.paused) v.play().catch(() => {}); else v.pause(); }} />
    ${sound && html`<button type="button" class="cm-snd" aria-label=${muted ? "Turn sound on" : "Turn sound off"} onClick=${(e) => { e.stopPropagation(); setMuted((m) => !m); }}><${Icon} name=${muted ? "soundOff" : "soundOn"} size="16" /></button>`}
  </div>`;
}

/** One Explore item (a GalleryItem): its video plays on hover, else its still, else the drawn style. Opens on Explore. */
export function WorkTile({ g, big = false, className = "", aspect }) {
  const { go } = useNav(); const ref = useRef(null);
  const ori = g.ori === "9:16" || g.ori === "vertical" ? "9:16" : g.ori === "1:1" ? "1:1" : "16:9";
  const ar = { "9:16": "9 / 16", "16:9": "16 / 9", "1:1": "1 / 1" }[ori];
  const play = () => { const v = ref.current; if (v) { v.muted = true; v.play().catch(() => {}); } };
  const stop = () => { const v = ref.current; if (v) { v.pause(); } };
  const open = () => go("/explore?side=community&v=" + encodeURIComponent(g.id));
  const media = g.video ? html`<video ref=${ref} src=${g.poster ? g.video : g.video + "#t=0.1"} poster=${g.poster || undefined} muted loop playsInline preload=${g.poster ? "none" : "metadata"} />`
    : g.poster ? html`<img src=${g.poster} alt="" loading="lazy" />`
    : g.style ? html`<${StyleVideo} s=${g.style} ori=${ori} className="fill" />`
    : html`<i class="cm-vid-blank" style=${{ background: washOf(g.id) }} />`;
  return html`<button type="button" class=${"cm-work" + (big ? " big" : "") + (className ? " " + className : "")} data-work=${g.id} style=${{ aspectRatio: big ? undefined : aspect || ar }} onMouseEnter=${play} onMouseLeave=${stop} onFocus=${play} onBlur=${stop} onClick=${open} aria-label=${g.title || "Open this edit"}>
    ${media}<i class="cm-work-sh" aria-hidden="true" />
    <span class="cm-work-t"><b>${g.title}</b><span class="cm-work-st"><span><${Icon} name="heart" size="14" />${fmtK(g.likes)}</span><span><${Icon} name="eye" size="14" />${fmtK(g.views)}</span></span></span>
  </button>`;
}

/** A link to someone's profile wrapping their avatar or name. */
export function ProfileLink({ handle, children, className = "" }) {
  const { go } = useNav();
  return html`<a class=${className} href=${"/u/" + handle} onClick=${(e) => { e.preventDefault(); e.stopPropagation(); go("/u/" + handle); }}>${children}</a>`;
}

/** Whether a video file is tall: reads its size in the browser ("vertical" or "horizontal"). */
export function videoOri(file) {
  return new Promise((resolve) => {
    try {
      const v = document.createElement("video"); const url = URL.createObjectURL(file);
      const done = (o) => { URL.revokeObjectURL(url); resolve(o); };
      v.preload = "metadata"; v.muted = true;
      v.onloadedmetadata = () => done(v.videoHeight > v.videoWidth ? "vertical" : "horizontal");
      v.onerror = () => done("horizontal");
      setTimeout(() => done("horizontal"), 4000);
      v.src = url;
    } catch { resolve("horizontal"); }
  });
}

/** Social links as safe web addresses: a full https link stays, a bare handle becomes that site's profile link. */
const SOCIAL = { instagram: ["Instagram", "https://instagram.com/"], youtube: ["YouTube", "https://youtube.com/@"], x: ["X", "https://x.com/"], tiktok: ["TikTok", "https://tiktok.com/@"], website: ["Website", "https://"] };
export const SOCIAL_KEYS = Object.keys(SOCIAL);
export const SOCIAL_LABEL = Object.fromEntries(Object.entries(SOCIAL).map(([k, [l]]) => [k, l]));
export function socialUrl(key, value) {
  const v = String(value || "").trim(); if (!v || !SOCIAL[key]) return null;
  let url;
  if (/^https?:\/\//i.test(v)) url = v;
  else if (key === "website") url = "https://" + v.replace(/^\/+/, "");
  else url = SOCIAL[key][1] + encodeURIComponent(v.replace(/^@/, ""));
  try { const u = new URL(url); return u.protocol === "https:" || u.protocol === "http:" ? u.href : null; } catch { return null; }
}
