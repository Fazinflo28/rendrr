#!/usr/bin/env node
// A stand-in for yt-dlp in tests: the info call prints details (or a site's refusal), the download copies a test clip.
import { copyFileSync, readFileSync, appendFileSync } from "node:fs";
const a = process.argv.slice(2);
if (process.env.FAKE_YTDLP_LOG) appendFileSync(process.env.FAKE_YTDLP_LOG, JSON.stringify(a) + "\n");
if (a.includes("--dump-single-json")) {
  const url = a[a.indexOf("--") + 1] || "";
  if (/BOTCHECKx/.test(url)) { process.stderr.write("ERROR: [youtube] BOTCHECKx: Sign in to confirm you’re not a bot. Use --cookies-from-browser\n"); process.exit(1); }
  process.stdout.write(JSON.stringify({ title: "My Ad \u0007 Reference", duration: /LONGVIDEO/.test(url) ? 3600 : 3, extractor_key: "Youtube", is_live: false }));
} else if (a.includes("--load-info-json")) {
  const out = a[a.indexOf("-o") + 1];
  JSON.parse(readFileSync(a[a.indexOf("--load-info-json") + 1], "utf8"));
  copyFileSync(process.env.FAKE_CLIP, out);
} else process.exit(2);
