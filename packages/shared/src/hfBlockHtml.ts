// A HyperFrames registry block (Apache 2.0, heygen-com/hyperframes) turned into a Rendrr custom graphic's code. A block is
// one HTML page whose script builds a paused GSAP timeline on window.__timelines[id] and reads its words and pictures
// from window.__hyperframes.getVariables(); timed parts carry data-start / data-duration (seconds). Rendrr's graphic
// clock calls window.renderFrame(t): the shim seeks every timeline to t (as HyperFrames' own GSAP adapter does:
// pause, seek(t, false)) and shows each timed part only inside its window. GSAP and the block's pictures and fonts are
// put in the page (the player has no network); the variables are the graphic's params (window.params).
import type { HfBlock } from "./hfBlocks";

const BRAND_FILE = /hyperframes|heygen/i;
/** A plain mark where a block shipped its maker's logo (the AI sends the real one as the param). */
export const PLACEHOLDER_LOGO = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect x="10" y="10" width="100" height="100" rx="26" fill="#ffffff" fill-opacity=".92"/><circle cx="60" cy="60" r="22" fill="none" stroke="#111" stroke-width="10"/></svg>`,
)}`;

const MIME: Record<string, string> = { svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf", js: "text/javascript", json: "application/json" };
export const assetMime = (path: string) => MIME[path.split(".").pop()!.toLowerCase()] ?? "application/octet-stream";
export const isBrandAsset = (path: string) => BRAND_FILE.test(path);

/** The params a block graphic starts with: each variable's default (pictures by their asset path, a logo placeholder). */
export function hfBlockParams(b: HfBlock): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  for (const v of b.vars) p[v.id] = v.default === "placeholder:logo" ? "placeholder:logo" : v.default;
  return p;
}

/**
 * The block's page as a Rendrr graphic. assets: each asset path of the block (as the page names it, e.g.
 * "assets/card.jpg") with its data: URL; gsap: GSAP's code (3.14.2, the version the blocks are written for).
 */
export function hfBlockHtml(html: string, b: HfBlock, o: { gsap: string; assets: Record<string, string> }): string {
  const assets: Record<string, string> = { ...o.assets };
  for (const k of Object.keys(assets)) if (isBrandAsset(k)) assets[k] = PLACEHOLDER_LOGO;
  assets["placeholder:logo"] = PLACEHOLDER_LOGO;
  // GSAP in the page, in place of the CDN or the block's own copy; no web fonts from the network.
  html = html.replace(/<script\b[^>]*\bsrc="[^"]*gsap[^"]*"[^>]*>\s*<\/script>/gi, "");
  html = html.replace(/<link\b[^>]*(fonts\.googleapis|fonts\.gstatic)[^>]*>/gi, "");
  html = html.replace(/@import\s+url\([^)]*fonts\.googleapis[^)]*\)\s*;?/gi, "");
  // Every asset path the page names (src, url(), a variable's default) becomes its data: URL.
  for (const [path, url] of Object.entries(assets).sort((a, z) => z[0].length - a[0].length)) {
    if (path === "placeholder:logo") continue;
    html = html.split(`./${path}`).join(url).split(path).join(url);
  }
  // What a frame shows depends on t alone unless the block also runs its own clock (CSS animations, rAF, timers).
  const pure = !/@keyframes|requestAnimationFrame|setTimeout|setInterval|animation\s*:/i.test(html);
  const defaults = JSON.stringify(hfBlockParams(b)).replace(/</g, "\\u003c");
  const map = JSON.stringify(assets).replace(/</g, "\\u003c");
  const shim = `<style>[data-rr-off],[data-rr-off] *{visibility:hidden!important}</style>
<script>${o.gsap.replace(/<\/script/gi, "<\\/script")}</script>
<script>(function(){
var D=${defaults},A=${map};
var pic=function(v){return typeof v==="string"&&Object.prototype.hasOwnProperty.call(A,v)?A[v]:v};
window.__timelines=window.__timelines||{};
window.__hyperframes={getVariables:function(){var p=window.params||{},o={};for(var k in D)o[k]=pic(D[k]);for(var k2 in p)if(k2!=="data")o[k2]=pic(p[k2]);return o}};
var clips=null;
window.renderFramePure=${pure};
window.renderFrame=function(t){
  var T=window.__timelines;for(var id in T){var tl=T[id];if(tl&&tl.seek){tl.pause&&tl.pause();tl.seek(t,false)}}
  clips=clips||Array.prototype.slice.call(document.querySelectorAll("[data-start]")).filter(function(el){return el.tagName!=="VIDEO"&&el.tagName!=="AUDIO"});
  for(var i=0;i<clips.length;i++){var el=clips[i],s=parseFloat(el.getAttribute("data-start")),d=parseFloat(el.getAttribute("data-duration"));
    if(!isFinite(s))continue;var on=t>=s-1e-6&&(!isFinite(d)||t<s+d-1e-6);
    if(on)el.removeAttribute("data-rr-off");else el.setAttribute("data-rr-off","")}
};
})();</script>`;
  const head = /<head\b[^>]*>/i.exec(html);
  html = head ? html.slice(0, head.index + head[0].length) + shim + html.slice(head.index + head[0].length) : shim + html;
  return `<!-- From the HyperFrames block "${b.name}" (heygen-com/hyperframes, Apache License 2.0), adapted for Rendrr. GSAP: standard no-charge license. -->\n${html}`;
}
