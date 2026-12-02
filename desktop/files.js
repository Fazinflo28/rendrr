// Files on this computer that the user's AI asked Rendrr to bring in (add_audio / add_footage fromComputer): the AI
// has the file here (it saved it to Downloads, say) but its own network cannot reach Rendrr. Rendrr hands this app a
// task: the file's path and a one-time upload link. The app sends the file itself, over its own network, after the
// user allows it.
// Security: only a regular file inside the user's Downloads, Desktop, Movies (Videos) or Music folders, by its real
// path (a link pointing out of them is refused), within its kind's size, and only once the user said yes.
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const https = require("node:https");

const MB = 1024 * 1024;
/** The most each kind may be: the same limits as the Rendrr card and the upload link. */
const LIMITS = { audio: 500 * MB, video: 2048 * MB, picture: 50 * MB };
const AUDIO = /\.(mp3|wav|m4a|aac|flac|ogg|opus|aiff?)$/i, PICTURE = /\.(png|jpe?g|webp|gif|heic|heif)$/i;
const kindOf = (p) => (AUDIO.test(p) ? "audio" : PICTURE.test(p) ? "picture" : "video");
const words = { audio: "500 MB", video: "2 GB", picture: "50 MB" };

/** The folders files may come from: their real paths (a folder that is not there is left out). */
function allowedRoots(getPath) {
  const out = [];
  for (const name of ["downloads", "desktop", "videos", "music"]) {
    try { const p = getPath(name); if (p) out.push(fs.realpathSync(p)); } catch { /* not on this computer */ }
  }
  return [...new Set(out)];
}

/**
 * Whether the path may be sent: { ok: true, real, size, kind, name, folder } or { ok: false, why }. The path must be
 * absolute; its real path (links followed) must be inside one of roots, a regular file, not empty, within its limit.
 */
function checkFile(asked, roots) {
  if (typeof asked !== "string" || !asked.trim()) return { ok: false, why: "No file was named." };
  let p = asked.trim();
  if (p.startsWith("~/") || p === "~") p = path.join(require("node:os").homedir(), p.slice(1));
  if (!path.isAbsolute(p)) return { ok: false, why: "Give the file's full path (for example ~/Downloads/song.wav)." };
  let real;
  try { real = fs.realpathSync(p); } catch { return { ok: false, why: `There is no file at ${asked}.` }; }
  const inside = roots.find((r) => real === r || real.startsWith(r.endsWith(path.sep) ? r : r + path.sep));
  if (!inside || real === inside) return { ok: false, why: "Rendrr only takes files from your Downloads, Desktop, Movies or Music folders. Move the file there, or drop it on the + in the Rendrr card." };
  let st;
  try { st = fs.statSync(real); } catch { return { ok: false, why: `There is no file at ${asked}.` }; }
  if (!st.isFile()) return { ok: false, why: "That is a folder, not a file." };
  if (!st.size) return { ok: false, why: "The file is empty." };
  const kind = kindOf(real);
  if (st.size > LIMITS[kind]) return { ok: false, why: `Over ${words[kind]}: ${kind === "audio" ? "audio goes" : kind + "s go"} up to ${words[kind]}.` };
  return { ok: true, real, size: st.size, kind, name: path.basename(real), folder: path.basename(inside) };
}

const TYPES = { wav: "audio/wav", mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac", ogg: "audio/ogg", opus: "audio/ogg", aif: "audio/aiff", aiff: "audio/aiff",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", mov: "video/quicktime", m4v: "video/mp4", webm: "video/webm", mkv: "video/x-matroska" };
const typeOf = (p) => TYPES[path.extname(p).slice(1).toLowerCase()] || "application/octet-stream";

/**
 * Streams the file to the one-time upload link (POST, the file as the body, its name in ?filename=) and gives back
 * the link's JSON answer. onPct(0..1) as it goes. Only http(s) links.
 */
function sendFile(file, url, { onPct, timeoutMs = 2 * 3600_000 } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch { return reject(new Error("The upload link is not a link.")); }
    if (u.protocol !== "https:" && u.protocol !== "http:") return reject(new Error("The upload link is not a web link."));
    u.searchParams.set("filename", path.basename(file));
    const size = fs.statSync(file).size;
    const req = (u.protocol === "https:" ? https : http).request(u, { method: "POST", headers: { "content-type": typeOf(file), "content-length": size }, timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        let j = null;
        try { j = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* not JSON */ }
        if (res.statusCode >= 200 && res.statusCode < 300 && j) resolve(j);
        else reject(new Error((j && j.error && (j.error.message || j.error)) || `Rendrr did not take the file (${res.statusCode}).`));
      });
    });
    req.on("timeout", () => req.destroy(new Error("Sending the file took too long.")));
    req.on("error", reject);
    let sent = 0;
    const s = fs.createReadStream(file);
    s.on("data", (c) => { sent += c.length; if (onPct) onPct(sent / size); });
    s.on("error", (e) => req.destroy(e));
    s.pipe(req);
  });
}

module.exports = { LIMITS, allowedRoots, checkFile, kindOf, sendFile };
