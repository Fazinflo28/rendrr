/* ===================== shared UI ===================== */
// Ported from ui/rendrr-ui.html (shared UI script). Changes: module imports/exports, the app contexts
// live here, the Player can play a real video (`src`), and Thumb shows a real frame when there is one.
import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useContext, createContext } from "react";
import htm from "htm";
import { createPortal } from "react-dom";
import { ASPECT_RATIO, aspectSize } from "@rendrr/shared";
import { PH_ICONS } from "./phIcons.js";
import { RENDRR_ICONS } from "./rendrrIcons.js";
// htm gives us HTML-style props; turn string styles into objects and plain attribute names into React's.
const parseStyle = (s) => Object.fromEntries(s.split(";").filter((d) => d.includes(":")).map((d) => { const i = d.indexOf(":"); return [d.slice(0, i).trim().replace(/-([a-z])/g, (_, c) => c.toUpperCase()), d.slice(i + 1).trim()]; }));
const PROP_MAP = { class: "className", for: "htmlFor", tabindex: "tabIndex", novalidate: "noValidate", autofocus: "autoFocus", readonly: "readOnly", autocomplete: "autoComplete" };
const h = (type, props, ...kids) => {
  if (props) { let p = null; for (const k in props) { const nk = PROP_MAP[k]; if (nk || (k === "style" && typeof props[k] === "string")) { p ||= { ...props }; if (nk) { p[nk] = props[k]; delete p[k]; } else p.style = parseStyle(props[k]); } } props = p || props; }
  return React.createElement(type, props, ...kids);
};
const html = htm.bind(h);

// mm:ss, or with ms true mm:ss.mmm (cuts are kept to the millisecond, so the timeline shows them).
const fmtTime = (s, ms = false) => { const t = Math.floor(Math.max(0, s || 0) * 1000 + 1e-6); const base = String(Math.floor(t / 60000)).padStart(2, "0") + ":" + String(Math.floor(t / 1000) % 60).padStart(2, "0"); return ms ? base + "." + String(t % 1000).padStart(3, "0") : base; };
const fmtLen = (s) => { const m = Math.floor(s / 60), sec = Math.round(s % 60); return m ? m + "m " + String(sec).padStart(2, "0") + "s" : sec + "s"; };
const fmtAgo = (t) => { const d = Math.max(0, Date.now() - t) / 60000; if (d < 1) return "Just now"; if (d < 60) return Math.round(d) + " min ago"; if (d < 60 * 24) return Math.round(d / 60) + " h ago"; return Math.round(d / 1440) + " d ago"; };
const initials = (n) => (n || "?").split(" ").map((x) => x[0]).slice(0, 2).join("").toUpperCase();

// Soft bold icons: thick rounded strokes (2.2px), squircle frames and filled inner accents, drawn on a 24px grid.
// `s` = stroked paths, `f` = filled shapes. Both use currentColor so they tint with the theme and active state.
const SQ = "M7 3.5h10a3.5 3.5 0 0 1 3.5 3.5v10a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V7A3.5 3.5 0 0 1 7 3.5z";
const ICONS = {
  grid: { s: "M5.5 4.5h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z M14.5 4.5h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z M5.5 13.5h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z M14.5 13.5h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z" },
  logo: { s: SQ, f: "M9 8.2l7 3.8-7 3.8z" },
  home: { s: "M4 10.5 12 4l8 6.5V18a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18z", f: "M10 20.5v-5.5a2 2 0 0 1 4 0v5.5z" },
  library: { s: SQ, f: "M3.5 7A3.5 3.5 0 0 1 7 3.5h10A3.5 3.5 0 0 1 20.5 7v2.5h-17z M9.5 12.5h5v2.4h-5z" },
  projects: { s: SQ, f: "M7.5 7.5h3.5v9H7.5z" },
  styles: { s: "M12 3.5l2.2 5.8 5.8 2.2-5.8 2.2L12 19.5l-2.2-5.8L4 11.5l5.8-2.2z", f: "M12 8.5l1.1 2.9 2.9 1.1-2.9 1.1-1.1 2.9-1.1-2.9-2.9-1.1 2.9-1.1z" },
  reviews: { s: "M7 4h10a3.5 3.5 0 0 1 3.5 3.5v6A3.5 3.5 0 0 1 17 17h-5.5L8 20.5V17H7a3.5 3.5 0 0 1-3.5-3.5v-6A3.5 3.5 0 0 1 7 4z", f: "M8 9h8v2.4H8z M8 12.6h5v2.4H8z" },
  connect: { s: "M7.5 15.5A3.5 3.5 0 0 1 7 8.5a5 5 0 0 1 9.8-1A3.75 3.75 0 0 1 17.5 15.5 M12 15.5v5 M8.5 20.5h7", f: "M9.5 15.5h5v2.6h-5z" },
  usage: { s: SQ, f: "M7 12.5h2.5v4.5H7z M10.75 7.5h2.5v9.5h-2.5z M14.5 10h2.5v7h-2.5z" },
  settings: { s: "M19.14 11.10 L21.18 11.35 L21.18 12.65 L19.14 12.90 L17.69 16.41 L18.95 18.03 L18.03 18.95 L16.41 17.69 L12.90 19.14 L12.65 21.18 L11.35 21.18 L11.10 19.14 L7.59 17.69 L5.97 18.95 L5.05 18.03 L6.31 16.41 L4.86 12.90 L2.82 12.65 L2.82 11.35 L4.86 11.10 L6.31 7.59 L5.05 5.97 L5.97 5.05 L7.59 6.31 L11.10 4.86 L11.35 2.82 L12.65 2.82 L12.90 4.86 L16.41 6.31 L18.03 5.05 L18.95 5.97 L17.69 7.59z", f: "M12 9.3a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4z" },
  search: { s: "M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12z M19.5 19.5l-4.3-4.3", f: "M10.5 7.8a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4z" },
  upload: { s: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z", f: "M12 7l4 4.2h-2.6V17h-2.8v-5.8H8z" },
  // Timeline tools (the editor's tool bar, like Premiere's).
  select: { f: "M6.2 3.6c-.4-.3-1 0-.9.5l2 15.2c.1.5.7.7 1.1.3l3.4-3.6 2.6 5.3c.2.4.7.6 1.1.4l1.3-.6c.4-.2.6-.7.4-1.1l-2.6-5.3 4.9-.6c.5-.1.7-.7.3-1.1z" },
  razor: { s: "M5.5 18.5 9 15", f: "M14.6 3.4a1.4 1.4 0 0 1 2 0l4 4a1.4 1.4 0 0 1 0 2L11 19H7v-4z" },
  ripple: { s: "M4 5v14 M20 5v14", f: "M7 9h5.5v6H7z M14 12l4-3.5v7z" },
  roll: { s: "M12 4v16", f: "M10 12 5 8.2v7.6z M14 12l5-3.8v7.6z" },
  slip: { s: "M4 6v12 M20 6v12 M8 12h8", f: "M7.5 12l3-3v6z M16.5 12l-3-3v6z" },
  slide: { s: "M3.5 12h17", f: "M9 7.5h6v9H9z M3.5 12l3-3v6z M20.5 12l-3-3v6z" },
  magnet: { s: "M6 4.5v7.5a6 6 0 0 0 12 0V4.5", f: "M4 3.5h4.2v4H4z M15.8 3.5H20v4h-4.2z" },
  flag: { s: "M6 21V3.8", f: "M6 3.8h11.5l-2.7 4.1 2.7 4.1H6z" },
  // Play and pause are plain shapes: a triangle, two bars.
  play: { f: "M7.5 4.6c0-.8.9-1.3 1.6-.9l11 6.9c.6.4.6 1.4 0 1.8l-11 6.9c-.7.4-1.6-.1-1.6-.9z" },
  pause: { f: "M6.5 4.5h3.6a.9.9 0 0 1 .9.9v13.2a.9.9 0 0 1-.9.9H6.5a.9.9 0 0 1-.9-.9V5.4a.9.9 0 0 1 .9-.9z M13.9 4.5h3.6a.9.9 0 0 1 .9.9v13.2a.9.9 0 0 1-.9.9h-3.6a.9.9 0 0 1-.9-.9V5.4a.9.9 0 0 1 .9-.9z" },
  undo: { s: "M4.5 9.5h9a5 5 0 0 1 0 10H9", f: "M4 9.5l5-4.5v9z" },
  redo: { s: "M19.5 9.5h-9a5 5 0 0 0 0 10H15", f: "M20 9.5l-5-4.5v9z" },
  scissors: { s: "M9 10.5 20 5 M9 13.5 20 19", f: "M6.5 4.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z M6.5 13.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" },
  trash: { s: "M5 7h14 M7 7l.8 12.5h8.4L17 7", f: "M9 3.5h6v3H9z M10 10h1.6v6.5H10z M12.4 10H14v6.5h-1.6z" },
  plus: { s: "M12 5v14 M5 12h14" },
  check: { s: "M5 12.5l4.5 4.5L19 7.5" },
  smile: { s: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z M8.5 14.2c.9 1.3 2.1 2 3.5 2s2.6-.7 3.5-2 M9 9.8v.4 M15 9.8v.4" },
  send: { s: "M12 18.5V6 M6.5 11.5L12 6l5.5 5.5" },
  x: { s: "M6 6l12 12 M18 6 6 18" },
  copy: { s: "M9.5 9.5H18a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-6.5a2 2 0 0 1-2-2z", f: "M4 6a2 2 0 0 1 2-2h8.5v2.5H6.5V15H4z" },
  link: { s: "M10 14a4 4 0 0 0 5.6 0l3-3a4 4 0 0 0-5.6-5.6l-1.5 1.5 M14 10a4 4 0 0 0-5.6 0l-3 3a4 4 0 0 0 5.6 5.6l1.5-1.5" },
  chev: { s: "M9.5 6l6 6-6 6" },
  down: { s: "M6 9.5l6 6 6-6" },
  back: { s: "M14.5 6l-6 6 6 6" },
  lock: { s: "M8 10.5V7.5a4 4 0 0 1 8 0v3", f: "M6.5 10.5h11a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z" },
  more: { f: "M6 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z M12 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z M18 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z" },
  comment: { s: SQ, f: "M4 8l8 5.5L20 8v2.6l-8 5.4-8-5.4z" },
  download: { s: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z", f: "M12 17l-4-4.2h2.6V7h2.8v5.8H16z" },
  alert: { s: "M10 4.3a2.3 2.3 0 0 1 4 0l7 12.2a2.3 2.3 0 0 1-2 3.5H5a2.3 2.3 0 0 1-2-3.5z", f: "M10.8 8.5h2.4v5.5h-2.4z M12 15.3a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8z" },
  spark: { s: "M12 3.5l1.9 5.6 5.6 1.9-5.6 1.9L12 18.5l-1.9-5.6L4.5 11l5.6-1.9z", f: "M18.5 3l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z" },
  film: { s: SQ, f: "M3.5 8.5h3v2.5h-3z M3.5 13h3v2.5h-3z M17.5 8.5h3v2.5h-3z M17.5 13h3v2.5h-3z M9.5 8l6 4-6 4z" },
  eye: { s: "M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z", f: "M12 8.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4z" },
  key: { s: "M13 12h8 M18 12v3.5 M15 12v2.5", f: "M8 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z M8 10.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6z" },
  user: { s: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z", f: "M12 7.2a2.9 2.9 0 1 0 0 5.8 2.9 2.9 0 0 0 0-5.8z M6.8 18a5.2 5.2 0 0 1 10.4 0 8.4 8.4 0 0 1-10.4 0z" },
  logout: { s: "M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10", f: "M14.5 7.5 20 12l-5.5 4.5v-3H9v-3h5.5z" },
  zap: { f: "M13.5 2.5 4.5 13.5h6l-1 8 9-11h-6z" },
  clock: { s: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z", f: "M10.9 7h2.2v5.4l3.2 1.9-1.1 1.9-4.3-2.6z" },
  refresh: { s: "M19.5 12a7.5 7.5 0 1 1-2.2-5.3", f: "M20.5 3.5v6.5H14z" },
  help: { s: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z M9.3 9.5a2.7 2.7 0 1 1 3.8 2.5c-.8.4-1.1.9-1.1 1.7", f: "M12 15.8a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8z" },
  mic: { s: "M6 11.5a6 6 0 0 0 12 0 M12 17.5v3 M9 20.5h6", f: "M12 3.5a3.5 3.5 0 0 1 3.5 3.5v4.5a3.5 3.5 0 0 1-7 0V7A3.5 3.5 0 0 1 12 3.5z" },
  image: { s: SQ, f: "M5 16.5l4.5-5 3 3.2 2-2 4.5 4.3V17a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z M15.5 7.5a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6z" },
  sun: { s: "M12 3v2 M12 19v2 M3 12h2 M19 12h2 M5.6 5.6l1.4 1.4 M17 17l1.4 1.4 M5.6 18.4 7 17 M17 7l1.4-1.4", f: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" },
  moon: { f: "M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" },
  monitor: { s: "M6 4.5h12a2.5 2.5 0 0 1 2.5 2.5v7a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 14V7A2.5 2.5 0 0 1 6 4.5z", f: "M10.8 16.5h2.4v2.5H16v2H8v-2h2.8z" },
  heart: { s: "M12 20s-7.5-4.6-7.5-10A4 4 0 0 1 12 7.6 4 4 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" },
  globe: { s: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z", f: "M8 6.5c2 0 3 1.5 2 3s-3 1-3 3 2 2 1 4-3 .5-3.5-1.5A8 8 0 0 1 8 6.5z M15.5 9c2 0 3.5 1 3.5 3s-2 1.5-2.5 3.5-2 2-3 1-1-2.5 0-3.5 0-2.5 2-4z" },
  broadcast: { s: "M8.5 15.5a5 5 0 0 1 0-7 M15.5 8.5a5 5 0 0 1 0 7 M6 18a8.5 8.5 0 0 1 0-12 M18 6a8.5 8.5 0 0 1 0 12", f: "M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z" },
  drive: { s: "M9 4h6l6 10.5-3 5.5H6l-3-5.5z M9 4l3 10.5h9 M15 4l-3 10.5-6 11", f: "M9.4 14.5h5.2l-2.6 4.5z" },
  laptop: { s: "M5 5.5h14a2 2 0 0 1 2 2V15H3V7.5a2 2 0 0 1 2-2z M2 18h20", f: "M9 15h6v2H9z" },
  folder: { s: "M3.5 7.5a3 3 0 0 1 3-3h3.2l2.3 2.6h6.5a3 3 0 0 1 3 3v6.9a3 3 0 0 1-3 3h-12a3 3 0 0 1-3-3z", f: "M3.5 10h17v1.8h-17z" },
  shared: { s: "M9 11a3.3 3.3 0 1 0 0-6.6A3.3 3.3 0 0 0 9 11z M2.8 19.5a6.2 6.2 0 0 1 12.4 0 M15.5 4.6a3.3 3.3 0 0 1 0 6.2 M17.8 13.6a6.2 6.2 0 0 1 3.4 5.9" },
  layers: { s: "M12 3.5 3.5 8 12 12.5 20.5 8z M3.5 12 12 16.5 20.5 12 M3.5 16 12 20.5 20.5 16", f: "M12 5 6 8l6 3 6-3z" },
  // The editor's tools (the right panel's Edit list).
  edit: { s: "M15.5 5a2.1 2.1 0 0 1 3 3L8.5 18l-4 1.5 1.5-4z M13.5 7l3 3" },
  lines: { s: "M4.5 6.5h15 M4.5 11h15 M4.5 15.5h9" },
  cc: { s: "M5 5.5h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z M10.6 10.1a2 2 0 1 0 0 3.8 M16.6 10.1a2 2 0 1 0 0 3.8" },
  // The editor's rail, drawn in one plain outline style (like the Edits app's): picture, notes, glyphs, rings.
  rMedia: { s: "M6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-11A2.5 2.5 0 0 1 6.5 4z M4.5 16.5l4.2-4.2a1.5 1.5 0 0 1 2.1 0l5.7 5.7 M14.2 15.8l1.6-1.6a1.5 1.5 0 0 1 2.1 0l1.6 1.6", f: "M15.5 7.2a1.7 1.7 0 1 1 0 3.4a1.7 1.7 0 0 1 0-3.4z" },
  rAudio: { s: "M9 17.5V6.8l10-2.3v10.7 M9 9.6l10-2.3", f: "M6.2 15.3a2.8 2.3 0 1 1 0 4.6a2.8 2.3 0 0 1 0-4.6z M16.2 13a2.8 2.3 0 1 1 0 4.6a2.8 2.3 0 0 1 0-4.6z" },
  rText: { t: "Aa", ts: 15.5 },
  rCaptions: { t: "CC", ts: 14.5 },
  rColor: { s: "M12 3.8a4.6 4.6 0 1 1 0 9.2a4.6 4.6 0 0 1 0-9.2z M8.2 10.4a4.6 4.6 0 1 1 0 9.2a4.6 4.6 0 0 1 0-9.2z M15.8 10.4a4.6 4.6 0 1 1 0 9.2a4.6 4.6 0 0 1 0-9.2z" },
  rMulticam: { s: "M4.5 7.5h9a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 3 15V9a1.5 1.5 0 0 1 1.5-1.5z M15 10.6l4.6-2.7a.6.6 0 0 1 .9.5v7.2a.6.6 0 0 1-.9.5L15 13.4" },
  rTranscript: { s: "M7 3.8h7.2L19 8.6V18a2.2 2.2 0 0 1-2.2 2.2H7A2.2 2.2 0 0 1 4.8 18V6A2.2 2.2 0 0 1 7 3.8z M14 4v4.6h4.6 M8.4 12.4h7.2 M8.4 16h4.6" },
  rReference: { s: "M6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-11A2.5 2.5 0 0 1 6.5 4z M9 4v6.5l2-1.5 2 1.5V4" },
  rAI: { s: "M12 3.5l1.7 4.6a3 3 0 0 0 1.8 1.8l4.6 1.7-4.6 1.7a3 3 0 0 0-1.8 1.8L12 19.7l-1.7-4.6a3 3 0 0 0-1.8-1.8L3.9 11.6l4.6-1.7a3 3 0 0 0 1.8-1.8z M19 3.5v3 M17.5 5h3" },
  rComments: { s: "M12 4.2c4.6 0 8.2 3.1 8.2 7s-3.6 7-8.2 7c-1 0-2-.1-2.9-.4L5 19.4l1.1-3.5c-1.4-1.3-2.3-2.9-2.3-4.7 0-3.9 3.6-7 8.2-7z" },
  quality: { s: "M4 7h16 M4 12h16 M4 17h16", f: "M7 5.2h2.4v3.6H7z M14 10.2h2.4v3.6H14z M9 15.2h2.4v3.6H9z" },
  gauge: { s: "M4.5 16.5a7.5 7.5 0 1 1 15 0 M12 16.5l3.5-4.5", f: "M12 15a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z" },
  type: { s: "M5 7V5h14v2 M12 5v14 M9 19h6" },
  wave: { s: "M3.5 12h2 M7.5 8v8 M11.5 4.5v15 M15.5 8v8 M19.5 10.5v3" },
  bubble: { s: "M12 4.5c4.7 0 8.5 3 8.5 6.8s-3.8 6.8-8.5 6.8c-1 0-2-.1-2.9-.4L5 19.5l1.2-3.4c-1.7-1.2-2.7-2.9-2.7-4.8 0-3.8 3.8-6.8 8.5-6.8z" },
  drop: { s: "M12 3.5s6.5 7 6.5 11a6.5 6.5 0 0 1-13 0c0-4 6.5-11 6.5-11z", f: "M8.6 14.2h2.2a1.6 1.6 0 0 0 1.2 1.5v2.2a3.6 3.6 0 0 1-3.4-3.7z" },
};
// The app's icon names that are drawn from Rendrr's own icon set (rendrrIcons.js), by the set's name for them.
const DS_ICON = {
  check: "check", x: "x", plus: "plus", trash: "trash", folder: "folder", drive: "drive", search: "search", laptop: "laptop",
  film: "film", chev: "chev", refresh: "refresh", clock: "clock", download: "line-download", scissors: "cut", link: "link",
  down: "chevd", image: "img", globe: "globe", play: "play", copy: "copy", heart: "heart", comment: "chat", bubble: "chat",
  zap: "bolt", layers: "layers", upload: "upload", edit: "pen", send: "send", wave: "wave", more: "dots", user: "user",
  users: "users", usersThree: "users", smile: "smile", reply: "reply", lock: "lock", eye: "eye", chats: "chats", undo: "undo",
  redo: "redo", share: "share", monitor: "monitor", megaphone: "mega", logout: "out", info: "info", hash: "hash", flag: "flag",
  file: "file", youtube: "ytb", pause: "pause", mic: "mic", magnet: "magnet", help: "help", hand: "handp", camera: "vid",
  "arrow-left": "arl", back: "arl", gem: "diamond", sparkles: "spark", spark: "spark", type: "text", verified: "seal",
  library: "folderopen", feed: "thread", academy: "grad", projects: "folder", key: "lock", styles: "sliders",
};
function Icon({ name, size }) {
  // Rendrr's own icon set first; Phosphor Bold for a name the set lacks, then the older drawn set.
  const ds = RENDRR_ICONS[DS_ICON[name] || ""];
  if (ds) return html`<svg viewBox=${ds[0]} width=${size} height=${size} aria-hidden="true" class="gi" fill="currentColor" dangerouslySetInnerHTML=${{ __html: ds[1] }} />`;
  const ph = PH_ICONS[name];
  if (ph) return html`<svg viewBox="0 0 256 256" width=${size} height=${size} aria-hidden="true" class="gi" fill="currentColor" dangerouslySetInnerHTML=${{ __html: ph }} />`;
  const ic = ICONS[name] || ICONS.more;
  return html`<svg viewBox="0 0 24 24" width=${size} height=${size} aria-hidden="true" class="gi">${ic.s && html`<path d=${ic.s} fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />`}${ic.f && html`<path d=${ic.f} fill="currentColor" stroke="none" />`}${ic.t && html`<text x="12" y="17.2" text-anchor="middle" font-size=${ic.ts || 14} font-weight="700" letter-spacing="-0.4" fill="currentColor" style="font-family: var(--font-display, inherit)">${ic.t}</text>`}</svg>`;
}

const Btn = ({ kind = "primary", size = "", icon, children, className = "", ...rest }) => html`<button class=${["btn", kind, size, icon && !children ? "icon" : "", className].join(" ")} ...${rest}>${icon && html`<${Icon} name=${icon} />`}${children}</button>`;
const Toggle = ({ on, onChange, id, label }) => html`<button id=${id} role="switch" aria-checked=${!!on} aria-label=${label} class=${"toggle" + (on ? " on" : "")} onClick=${() => onChange(!on)} />`;
// JS masonry: fills every column edge to edge (shortest column first), unlike CSS columns which leave trailing columns empty.
const ORI_H = { "9:16": 16 / 9, "16:9": 9 / 16, "1:1": 1, "4:5": 5 / 4, "16:10": 10 / 16 };
// The column count is measured before the first paint (a layout effect), so the tiles never show in a wrong count first.
const useIsoLayout = typeof window !== "undefined" ? useLayoutEffect : useEffect;
// cols: at most this many columns (as many as fit at colWidth or wider); without it, as many as fit at colWidth.
function Masonry({ items, render, oriOf, colWidth = 230, gap = 6, cols: maxCols }) {
  const ref = useRef();
  const fit = (w) => { const n = Math.max(2, Math.floor((w + gap) / (colWidth + gap))); return maxCols ? Math.min(maxCols, n) : n; };
  const guess = () => (typeof window === "undefined" ? 4 : fit(Math.min(window.innerWidth, 1600) * 0.8));
  const [cols, setCols] = useState(guess);
  useIsoLayout(() => { const el = ref.current; if (!el) return; const calc = () => { const n = fit(el.clientWidth); setCols((c) => (c === n ? c : n)); }; calc(); const ro = new ResizeObserver(calc); ro.observe(el); return () => ro.disconnect(); }, [colWidth, gap, maxCols]);
  const buckets = Array.from({ length: cols }, () => ({ h: 0, items: [] }));
  for (const it of items) { const b = buckets.reduce((a, c) => (c.h < a.h ? c : a)); b.items.push(it); b.h += (ORI_H[oriOf(it)] || 1) + gap / colWidth; }
  return html`<div class="jm" ref=${ref} style=${{ gap: gap + "px" }}>${buckets.map((b, i) => html`<div key=${i} class="jm-col" style=${{ gap: gap + "px" }}>${b.items.map(render)}</div>`)}</div>`;
}
// The gallery's loading state: tiles of mixed shapes in the same columns the real tiles use.
const SK_ORI = ["9:16", "16:9", "9:16", "1:1", "4:5", "9:16", "16:9", "1:1", "9:16", "4:5", "9:16", "16:9"];
const MasonrySkeleton = ({ n = 12 }) => html`<${Masonry} items=${Array.from({ length: n }, (_, i) => ({ id: i, ori: SK_ORI[i % SK_ORI.length] }))} oriOf=${(x) => x.ori} render=${(x) => html`<div key=${x.id} class="skeleton" style=${{ aspectRatio: String(ASPECT_RATIO[x.ori] || 9 / 16), borderRadius: "14px" }} />`} />`;
// A "…" button with a short menu of actions (the less used ones, so a page shows only its main buttons).
// items: [{ id, label, icon, onClick, danger }]. Closes on outside click, Escape or a pick.
function MoreMenu({ id, items, label = "More", size = "sm" }) {
  const [open, setOpen] = useState(false); const ref = useRef();
  useEffect(() => { if (!open) return; const k = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); }; const esc = (e) => e.key === "Escape" && setOpen(false); window.addEventListener("mousedown", k); window.addEventListener("keydown", esc); return () => { window.removeEventListener("mousedown", k); window.removeEventListener("keydown", esc); }; }, [open]);
  return html`<div class="dd" ref=${ref}>
    <${Btn} kind="ghost" size=${size} icon="more" id=${id} aria-label=${label} title=${label} aria-haspopup="menu" aria-expanded=${open} onClick=${(e) => { e.stopPropagation(); setOpen((o) => !o); }} />
    ${open && html`<div class="menu dd-menu" role="menu">${items.filter(Boolean).map((it) => html`<button key=${it.id || it.label} id=${it.id} class=${"item" + (it.danger ? " danger" : "")} role="menuitem" disabled=${!!it.disabled} title=${it.title} onClick=${(e) => { e.stopPropagation(); setOpen(false); it.onClick(); }}>${it.icon ? html`<${Icon} name=${it.icon} />` : html`<span style="width:16px" />`}${it.label}</button>`)}</div>`}
  </div>`;
}
// A small dropdown: a secondary button that opens a menu of options. Closes on outside click or Escape.
function Dropdown({ value, options, onChange, id, size = "sm", icon, left }) {
  const [open, setOpen] = useState(false); const ref = useRef();
  useEffect(() => { if (!open) return; const k = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); }; const esc = (e) => e.key === "Escape" && setOpen(false); window.addEventListener("mousedown", k); window.addEventListener("keydown", esc); return () => { window.removeEventListener("mousedown", k); window.removeEventListener("keydown", esc); }; }, [open]);
  const cur = options.find((o) => o.value === value) || options[0];
  return html`<div class="dd" ref=${ref}>
    <button class=${"btn secondary " + size} id=${id} aria-haspopup="menu" aria-expanded=${open} onClick=${() => setOpen((o) => !o)}>${icon && html`<${Icon} name=${icon} size="14" />`}${cur?.label}<${Icon} name="down" size="14" /></button>
    ${open && html`<div class=${"menu dd-menu" + (left ? " left" : "")} role="menu">${options.map((o) => html`<button key=${o.value} class=${"item" + (o.value === value ? " on" : "")} role="menuitem" data-value=${o.value} onClick=${() => { onChange(o.value); setOpen(false); }}>${o.value === value ? html`<${Icon} name="check" />` : html`<span style="width:16px" />`}${o.label}</button>`)}</div>`}
  </div>`;
}
const Seg = ({ value, options, onChange, size = "" }) => html`<div class=${"seg " + size} role="tablist">${options.map((o) => { const v = typeof o === "string" ? o : o.value; const l = typeof o === "string" ? o : o.label; return html`<button key=${v} role="tab" aria-selected=${value === v} class=${value === v ? "on" : ""} onClick=${() => onChange(v)}>${l}</button>`; })}</div>`;
const Chip = ({ tone = "brand", size = "", children, ...rest }) => html`<span class=${"chip " + tone + " " + size} ...${rest}>${children}</span>`;
const Field = ({ label, hint, children, id }) => html`<div class="field">${label && html`<label for=${id}>${label}</label>`}${children}${hint && html`<span class="hint">${hint}</span>`}</div>`;

const StatusChip = ({ status }) => { const map = { "Draft": "neutral", "Rendering": "brand", "Preview ready": "brand", "In review": "neutral", "Changes requested": "ink", "Approved": "brand", "Final ready": "brand", "ready": "brand", "failed": "ink", "missing": "ink", "expired": "ink", "paused": "neutral" }; const label = { ready: "Ready", linking: "Linking", preview: "Making preview", previewing: "Making preview", uploading: "Uploading preview", processing: "Processing", failed: "Failed", missing: "Source missing", expired: "Preview expired", paused: "Paused" }[status] || status; const busy = ["Rendering", "processing", "linking", "preview", "previewing", "uploading"].includes(status); return html`<${Chip} tone=${map[status] || "neutral"} size="sm">${busy ? html`<i class="dot brand pulse" />` : null}${label}<//>`; };

// ---------- toasts ----------
const ToastCtx = createContext(() => {});
function ToastHost({ children }) {
  const [items, setItems] = useState([]);
  // A toast slides in from the right, shows a bar running down to when it goes, then slides out (as the mock).
  const push = useCallback((text, opts = {}) => {
    const id = Math.random(); const ms = opts.ms || 2600;
    setItems((x) => [...x.slice(-2), { id, text, ...opts, ms }]);
    setTimeout(() => setItems((x) => x.map((i) => (i.id === id ? { ...i, out: true } : i))), Math.max(0, ms - 300));
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), ms);
  }, []);
  // action: { label, onClick } shows a button in the toast (Undo after a delete).
  return html`<${ToastCtx.Provider} value=${push}>${children}<div class="toasts" aria-live="polite">${items.map((t) => html`<div key=${t.id} class=${"toast " + (t.tone || "") + (t.out ? " out" : "")} style=${{ "--dur": t.ms + "ms" }}><i class="tbar" aria-hidden="true" />${t.icon && html`<${Icon} name=${t.icon} />`}<span class="grow">${t.text}</span>${t.action && html`<button class="toast-act" data-toast-action=${t.action.label} onClick=${() => { setItems((x) => x.filter((i) => i.id !== t.id)); t.action.onClick(); }}>${t.action.label}</button>`}</div>`)}</div><//>`;
}
const useToast = () => useContext(ToastCtx);

// ---------- modal ----------
// A window over the page. It is drawn at the top of the app (a portal into #root), not inside the page: on iPhones the
// page's scrolling area kept it underneath the top bar and the tab bar, which covered its buttons. On a phone the
// window follows the part of the screen the keyboard leaves free, so a name box and its button stay in view.
function Modal({ title, sub, onClose, children, wide, footer }) {
  // Closing by the X, the scrim or Escape swings the dialog out first (the mock's dialogOut), then closes.
  const [closing, setClosing] = useState(false);
  const shut = useCallback(() => { if (!onClose) return; if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { onClose(); return; } setClosing(true); setTimeout(() => onClose(), 190); }, [onClose]);
  useEffect(() => { const k = (e) => e.key === "Escape" && shut(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [shut]);
  const scrim = useRef(null);
  useEffect(() => {
    const vv = window.visualViewport, el = scrim.current;
    if (!vv || !el) return;
    // Inside #root's zoom (80 to 100% on a computer, by window width; read on every fit), so lengths are divided by it to cover the real screen.
    const fit = () => { const z = parseFloat(getComputedStyle(el.parentElement || el).zoom) || 1; const hgt = vv.height / z; el.style.top = vv.offsetTop / z + "px"; el.style.height = hgt + "px"; el.style.bottom = "auto"; el.style.setProperty("--vvh", hgt + "px"); };
    fit(); vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
  }, []);
  const node = html`<div class=${"scrim" + (closing ? " closing" : "")} ref=${scrim} onMouseDown=${(e) => e.target === e.currentTarget && shut()}><div class=${"modal" + (wide ? " wide" : "")} role="dialog" aria-modal="true" aria-label=${title}>
    <div class="modal-head"><div><h2 class="t-title">${title}</h2>${sub && html`<p class="muted">${sub}</p>`}</div>${onClose && html`<${Btn} kind="quiet" icon="x" aria-label="Close" onClick=${shut} />`}</div>
    ${children}
    ${footer && html`<div class="row modal-foot" style="justify-content:flex-end">${footer}</div>`}
  </div></div>`;
  const host = typeof document !== "undefined" ? document.getElementById("root") || document.body : null;
  return host ? createPortal(node, host) : node;
}

// ---------- async states ----------
// status: loading | ready | empty | error. Pages remember what they loaded (for the browser tab's life): going back to
// a page shows it at once from memory and refreshes it in the background. A change sent to the server (any write)
// forgets them all, so a page never shows something just deleted or renamed elsewhere.
const memo = new Map(); // key -> { data, writes }
const writes = () => globalThis.__rendrrWrites || 0;
const keyOf = (fn, deps) => { try { return fn.toString() + "|" + JSON.stringify(deps); } catch { return null; } };
function remembered(key) {
  const m = key && memo.get(key);
  return m && m.writes === writes() ? m.data : undefined;
}
function remember(key, data) {
  if (!key) return;
  memo.delete(key); memo.set(key, { data, writes: writes() });
  if (memo.size > 80) memo.delete(memo.keys().next().value);
}
const isEmpty = (data) => data == null || (Array.isArray(data) && data.length === 0);
/** Forgets every remembered page (another account signed in or out: nothing of the last one may show). */
const forgetPages = () => { globalThis.__rendrrWrites = (globalThis.__rendrrWrites || 0) + 1; memo.clear(); };
function useAsync(fn, deps = []) {
  const key = keyOf(fn, deps);
  const first = remembered(key);
  const [s, set] = useState(() => (first !== undefined ? { status: isEmpty(first) ? "empty" : "ready", data: first, error: null } : { status: "loading", data: null, error: null }));
  const n = useRef(0);
  // keep: refresh in the background. What is on screen stays until the new data arrives (no blank, no skeleton),
  // and a failed refresh leaves it as it was. Pages that poll (the Library while a video is processed) use this.
  const load = useCallback((opts) => {
    const me = ++n.current;
    const cached = remembered(key);
    const keep = !!opts?.keep || cached !== undefined;
    if (cached !== undefined) set((x) => (x.data === cached ? x : { status: isEmpty(cached) ? "empty" : "ready", data: cached, error: null }));
    else set((x) => (keep && x.data != null ? x : { ...x, status: "loading", error: null }));
    Promise.resolve().then(fn).then((data) => { if (n.current !== me) return; remember(key, data); set({ status: isEmpty(data) ? "empty" : "ready", data, error: null }); })
      .catch((error) => { if (n.current !== me) return; set((x) => (keep && x.data != null ? x : { status: "error", data: null, error })); });
  }, deps);
  useEffect(() => { load(); }, [load]);
  return { ...s, reload: () => load({ keep: true }), setData: (fnOrData) => set((x) => { const data = typeof fnOrData === "function" ? fnOrData(x.data) : fnOrData; remember(key, data); return { ...x, data, status: isEmpty(data) ? "empty" : "ready" }; }) };
}
const Skeleton = ({ rows = 3, card = true }) => html`<div class=${card ? "card" : ""} aria-busy="true"><div class="col">${Array.from({ length: rows }).map((_, i) => html`<div key=${i} class="skeleton sk-line" style=${{ width: (85 - i * 17) + "%" }} />`)}</div></div>`;
const GridSkeleton = ({ n = 6 }) => html`<div class="grid" aria-busy="true">${Array.from({ length: n }).map((_, i) => html`<div key=${i} class="card tight"><div class="skeleton" style="aspect-ratio:16/10" /><div class="col" style="padding-top:12px"><div class="skeleton sk-line" style="width:70%" /><div class="skeleton sk-line" style="width:40%" /></div></div>`)}</div>`;
const EmptyState = ({ icon = "film", title, text, action }) => html`<div class="state"><div class="ico"><${Icon} name=${icon} /></div><h3 class="t-heading">${title}</h3>${text && html`<p>${text}</p>`}${action}</div>`;
// back: { label, onClick } for a way out (an edit or a review that is gone cannot be tried again).
const ErrorState = ({ error, onRetry, back, title }) => {
  const gone = error?.status === 404 || error?.code === "not-found";
  return html`<div class="state" role="alert"><div class="ico err"><${Icon} name="alert" /></div><h3 class="t-heading">${title || (gone ? "Not found" : "Something went wrong")}</h3><p>${error?.message || "Please try again."}</p><div class="row" style="gap:8px;justify-content:center">${back && html`<${Btn} kind="secondary" size="sm" icon="back" onClick=${back.onClick}>${back.label}<//>`}${onRetry && html`<${Btn} kind="secondary" size="sm" icon="refresh" onClick=${onRetry}>Try again<//>`}</div></div>`;
};
// Picks the view for a useAsync result. `whenEmpty` may be null to treat empty as ready.
// The skeleton is laid out from the first frame (so nothing moves when it shows) and fades in after a moment (so a quick
// load shows nothing at all, then the page): no blank box, no flash.
function Async({ q, skeleton, whenEmpty, children, errorBack }) {
  if (q.status === "loading") return html`<div class="sk-wrap" aria-busy="true">${skeleton || html`<${Skeleton} />`}</div>`;
  if (q.status === "error") return html`<${ErrorState} error=${q.error} onRetry=${q.error?.status === 404 || q.error?.code === "not-found" ? null : q.reload} back=${errorBack} />`;
  if (q.status === "empty" && whenEmpty) return whenEmpty;
  return children(q.data);
}

// ---------- video player ----------
// Plays a fake scene, or a real <video> (Player `src`), which is then the clock. `comments` show as dots on the
// scrub bar. With `clock` (keptClock from @rendrr/shared) the time is EDIT time: the footage plays its kept parts
// back to back and the video jumps from part to part, so the player plays the edit as it will render.
// With `seq` (a sequence: several videos, J/L cuts) the clock is the wall clock; the player's media follow it, and
// hold it (attachGate) while the picture that should show is still loading.
// Speed (Dec 1): while it plays, the time moves 60 times a second only in what draws it (the picture, the playhead,
// the timecode: Live and useLiveTime subscribe to it); the page that owns the playback re-renders a few times a second
// (LIVE_MS), not on every frame (the whole editor re-rendering every frame dropped half the frames). pb.time is a
// getter on the live time, so a click (split, cut, mark) always takes the exact moment, never a stale one.
const LIVE_MS = 250;
function usePlayback(duration, { cuts = [], clock = null, seq = false } = {}) {
  const [, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const ref = useRef({ time: 0, playing: false, cuts, clock, video: null, part: 0, seq, gate: null, subs: new Set(), shown: 0 });
  ref.current.cuts = cuts; ref.current.clock = clock && clock.kept.length ? clock : null; ref.current.seq = seq;
  const tell = (t) => { for (const f of ref.current.subs) f(t); };
  // Paused: the owner re-renders on the exact moment it stopped at.
  useEffect(() => { ref.current.playing = playing; if (!playing) setTime(ref.current.time); }, [playing]);
  useEffect(() => {
    if (!playing) return;
    let last = performance.now(), id = 0;
    const tick = () => {
      const n = performance.now(); const el = ref.current.video; const ck = ref.current.clock;
      let t;
      if (ref.current.seq) {
        const ok = !ref.current.gate || ref.current.gate();
        t = ref.current.time + (ok ? (n - last) / 1000 : 0);
      } else if (ck) {
        let i = Math.min(ref.current.part, ck.kept.length - 1);
        if (el && el.readyState >= 2 && !el.seeking) {
          const src = el.currentTime;
          if (src >= ck.kept[i].end - 0.02) {
            i += 1; // end of this part: on to the next one
            if (i < ck.kept.length) { el.currentTime = ck.kept[i].start; ref.current.part = i; t = ck.offsets[i]; } else t = ck.total;
          } else if (src < ck.kept[i].start - 0.3) { i = ck.partAt(ck.toOutput(src)); ref.current.part = i; t = ck.toOutput(src, i); }
          else t = ck.toOutput(src, i);
        } else if (!el) { t = ref.current.time + (n - last) / 1000; ref.current.part = ck.partAt(t); }
        else t = ref.current.time;
      } else {
        t = el ? (el.readyState >= 2 && !el.seeking ? el.currentTime : ref.current.time) : ref.current.time + (n - last) / 1000;
        for (const c of ref.current.cuts) if (t >= c.start && t < c.end) { t = c.end; if (el) el.currentTime = t; } // skip cut parts
      }
      last = n;
      const end = t >= duration - 0.01 || (el && el.ended);
      if (end) { t = Math.min(duration, t); setPlaying(false); }
      ref.current.time = t; tell(t);
      if (end || n - ref.current.shown >= LIVE_MS) { ref.current.shown = n; setTime(t); }
      if (!end) id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, duration]);
  const toSource = useCallback((t) => (ref.current.clock && !ref.current.seq ? ref.current.clock.toSource(t) : t), []);
  const seek = useCallback((t) => {
    // The picture and the playhead move at once (Live, urgent); the rest of the page follows when React has time
    // (a transition), so dragging the playhead stays smooth on a long edit.
    const v = Math.min(duration, Math.max(0, t)); ref.current.time = v; tell(v); React.startTransition(() => setTime(v));
    if (ref.current.seq) return; // the media follow the time
    const ck = ref.current.clock; if (ck) ref.current.part = ck.partAt(v);
    const el = ref.current.video; const s = toSource(v);
    if (el && Math.abs(el.currentTime - s) > 0.04) { try { el.currentTime = s; } catch {} }
  }, [duration]);
  const attach = useCallback((el) => { ref.current.video = el; }, []);
  const attachGate = useCallback((fn) => { ref.current.gate = fn; }, []);
  // A trim that makes the edit shorter than the playhead's place brings the playhead back to the new end.
  useEffect(() => { if (duration > 0 && ref.current.time > duration) seek(duration); }, [duration, seek]);
  const subscribe = useCallback((f) => { ref.current.subs.add(f); return () => ref.current.subs.delete(f); }, []);
  const now = useCallback(() => ref.current.time, []);
  return { get time() { return ref.current.time; }, now, subscribe, playing, setPlaying, seek, attach, attachGate, toSource, toggle: () => setPlaying((p) => (ref.current.time >= duration - 0.01 ? (seek(0), true) : !p)) };
}
/** The playback time at full rate while it plays (60 a second), for what draws it; paused, the exact time. */
function useLiveTime(pb) {
  const [t, setT] = useState(() => pb.time);
  useEffect(() => (pb.subscribe ? pb.subscribe(setT) : undefined), [pb.subscribe]);
  return pb.playing ? t : pb.time;
}
/** Renders children(time, pb) at full rate while playing: only this part of the page redraws every frame. The pb it
 * passes on holds that time (pb.time), so a Player inside it moves its picture, scrub bar and timecode every frame. */
function Live({ pb, children }) {
  const t = useLiveTime(pb);
  const live = { ...pb, time: t };
  return children(t, live);
}
const QUALITIES = ["Auto", "720p", "480p"];
// Draws the current fake frame to a canvas so a snapshot is a real image.
function drawFrame({ aspect, time, caption, captionLook, zoom }) {
  const { width: W, height: H } = aspectSize(aspect, aspect === "1:1" ? 1280 : 720);
  const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
  g.save(); g.translate(W / 2, H * .4); g.scale(zoom, zoom); g.translate(-W / 2, -H * .4);
  const bg = g.createRadialGradient(W * .35, H * .4, 0, W * .35, H * .4, Math.max(W, H) * .75); bg.addColorStop(0, "#2a2a2a"); bg.addColorStop(1, "#0a0a0a"); g.fillStyle = bg; g.fillRect(-W, -H, W * 3, H * 3);
  const sway = Math.sin(time * 1.3) * (W * .006);
  const bw = W * .46, bh = H * .7; const body = g.createLinearGradient(0, H - bh, 0, H); body.addColorStop(0, "#3a3a3a"); body.addColorStop(1, "#161616"); g.fillStyle = body;
  g.beginPath(); g.moveTo(W / 2 - bw / 2 + sway, H); g.lineTo(W / 2 - bw / 2 + sway, H - bh + bw * .45); g.quadraticCurveTo(W / 2 + sway, H - bh - bw * .2, W / 2 + bw / 2 + sway, H - bh + bw * .45); g.lineTo(W / 2 + bw / 2 + sway, H); g.fill();
  const r = W * .11; const head = g.createLinearGradient(0, H * .14, 0, H * .14 + r * 2); head.addColorStop(0, "#4a4a4a"); head.addColorStop(1, "#222"); g.fillStyle = head; g.beginPath(); g.arc(W / 2 + sway * 1.5, H * .14 + r, r, 0, Math.PI * 2); g.fill();
  g.restore();
  if (caption) { const fs = Math.round(W * .032); g.font = `600 ${fs}px Inter, system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; const tw = Math.min(W * .8, g.measureText(caption).width + fs * 1.4); const y = H * .82; if (captionLook === "bold") { g.fillStyle = "#fcfdff"; g.beginPath(); g.roundRect((W - tw) / 2, y - fs, tw, fs * 2, fs); g.fill(); g.fillStyle = "#0a0a0a"; g.fillText(caption.toUpperCase(), W / 2, y); } else if (captionLook === "outline") { g.lineWidth = fs * .18; g.strokeStyle = "#000"; g.strokeText(caption, W / 2, y); g.fillStyle = "#fff"; g.fillText(caption, W / 2, y); } else { g.fillStyle = "rgba(0,0,0,.55)"; g.beginPath(); g.roundRect((W - tw) / 2, y - fs, tw, fs * 2, fs * .5); g.fill(); g.fillStyle = "#fff"; g.fillText(caption, W / 2, y); } }
  g.fillStyle = "rgba(255,255,255,.7)"; g.font = `500 ${Math.round(W * .018)}px Inter, system-ui, sans-serif`; g.textAlign = "left"; g.textBaseline = "top"; g.fillText(fmtTime(time, true), W * .02, H * .02);
  return c.toDataURL("image/png");
}
function drawVideoFrame(video, { caption, captionLook, zoom = 1, aspect }) {
  const { width: W, height: H } = aspectSize(aspect, aspect === "1:1" ? 1280 : 720);
  const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
  g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
  const vw = video.videoWidth || W, vh = video.videoHeight || H; const k = Math.max(W / vw, H / vh) * zoom;
  g.drawImage(video, (W - vw * k) / 2, (H - vh * k) * 0.4, vw * k, vh * k);
  if (caption) { const fs = Math.round(W * .032); g.font = `600 ${fs}px Inter, system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; const tw = Math.min(W * .8, g.measureText(caption).width + fs * 1.4); const y = H * .82; if (captionLook === "bold") { g.fillStyle = "#fcfdff"; g.beginPath(); g.roundRect((W - tw) / 2, y - fs, tw, fs * 2, fs); g.fill(); g.fillStyle = "#0a0a0a"; g.fillText(caption.toUpperCase(), W / 2, y); } else if (captionLook === "outline") { g.lineWidth = fs * .18; g.strokeStyle = "#000"; g.strokeText(caption, W / 2, y); g.fillStyle = "#fff"; g.fillText(caption, W / 2, y); } else { g.fillStyle = "rgba(0,0,0,.55)"; g.beginPath(); g.roundRect((W - tw) / 2, y - fs, tw, fs * 2, fs * .5); g.fill(); g.fillStyle = "#fff"; g.fillText(caption, W / 2, y); } }
  return c.toDataURL("image/png"); // throws when the video is from another origin without CORS
}
// framing (position and scale, after the fit) moves and scales the fitted picture like the render's overlay.
// The footage turned clockwise like the render (transpose before the fit): the element is rotated and, for a quarter
// turn, given the swapped size so "cover" fills the frame; the 40%-down framing follows the turn.
// crop: where the fit cuts the turned picture (fitCrop; default the middle across, 40% down), mapped to the element's
// own axes when it is turned.
function turnedVideoStyle(rotate, aspect, crop = null) {
  if (!rotate) return null;
  const { cx, cy } = crop || { cx: 0.5, cy: 0.4 };
  const pos = (a, b) => `${Math.round(a * 1000) / 10}% ${Math.round(b * 1000) / 10}%`;
  const ar = ASPECT_RATIO[aspect] || 16 / 9;
  if (rotate === 180) return { position: "absolute", inset: 0, width: "100%", height: "100%", transform: "rotate(180deg)", objectPosition: pos(1 - cx, 1 - cy) };
  return { position: "absolute", left: "50%", top: "50%", width: `${100 / ar}%`, height: `${100 * ar}%`, transform: `translate(-50%, -50%) rotate(${rotate}deg)`, objectPosition: rotate === 90 ? pos(cy, 1 - cx) : pos(1 - cy, cx) };
}
/** The <video> style that fits it like the render: turned, covering the frame, cut where `crop` says. */
function fitVideoStyle(rotate, aspect, crop = null) {
  return turnedVideoStyle(rotate, aspect, crop) || { position: "absolute", inset: 0, width: "100%", height: "100%", objectPosition: crop ? `${Math.round(crop.cx * 1000) / 10}% ${Math.round(crop.cy * 1000) / 10}%` : "50% 40%" };
}
// tools: the editor's extras (preview quality, snapshot, the timecode over the picture); the Library and the client's
// review page show only play, time and the seek bar, so the seek bar gets the room on a phone.
function Player({ pb, duration, caption, captionDrawn = false, captionLook = "clean", zoom = 1, aspect = "16:9", marks = [], onMark, onClickVideo, showControls = true, style = {}, onSnapshot, children, src, videoFit = "contain", onVideoError, muted = false, overlay = null, zoomTransition = true, rotate = 0, framing = null, media = null, tools = false }) {
  const ar = ASPECT_RATIO[aspect] ? aspect.replace(":", " / ") : "16 / 9";
  const toast = useToast();
  // Real footage: the <video> follows the playback state; pb uses it as its clock.
  const videoRef = useRef(null);
  useEffect(() => { pb.attach?.(src ? videoRef.current : null); return () => pb.attach?.(null); }, [src]);
  // pb.toSource: the footage moment for the player's time (edit time when the player plays an edit).
  const srcTime = () => (pb.toSource ? pb.toSource(pb.time) : pb.time);
  useEffect(() => { const el = videoRef.current; if (!el || !src) return; if (pb.playing) { if (Math.abs(el.currentTime - srcTime()) > 0.3) el.currentTime = srcTime(); el.play().catch(() => pb.setPlaying(false)); } else el.pause(); }, [pb.playing, src]);
  useEffect(() => { const el = videoRef.current; if (!el || !src || pb.playing) return; if (Math.abs(el.currentTime - srcTime()) > 0.04) { try { el.currentTime = srcTime(); } catch {} } }, [pb.time, src]);
  useEffect(() => { if (videoRef.current) videoRef.current.muted = !!muted; }, [muted, src]); // the render mutes picture without dialogue
  const [quality, setQuality] = useState("Auto"); const [qMenu, setQMenu] = useState(false); const [switching, setSwitching] = useState(false); const [snap, setSnap] = useState(null);
  const effective = quality === "Auto" ? "720p" : quality; // the player streams the 720p preview copy; finals are 1080p
  const pickQuality = (q) => { setQMenu(false); if (q === quality) return; setSwitching(true); setQuality(q); setTimeout(() => setSwitching(false), 650); };
  const takeSnapshot = (e) => { e?.stopPropagation(); pb.setPlaying(false); try { let url; const shown = media ? document.querySelector("video[data-on='1']") : null; try { url = shown ? drawVideoFrame(shown, { caption, captionLook, zoom, aspect }) : src && videoRef.current ? drawVideoFrame(videoRef.current, { caption, captionLook, zoom, aspect }) : null; } catch { url = null; } url ||= drawFrame({ aspect, time: pb.time, caption, captionLook, zoom }); setSnap({ url, time: pb.time }); onSnapshot?.({ url, time: pb.time }); } catch (err) { toast("Could not take a snapshot: " + err.message); } };
  const copySnap = async () => { try { const blob = await (await fetch(snap.url)).blob(); await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); toast("Snapshot copied", { icon: "check", tone: "brand" }); } catch { toast("Copy is blocked here. Right click the image to save it.", { ms: 4000 }); } };
  const pct = duration ? Math.min(100, Math.max(0, (pb.time / duration) * 100)) : 0; // never past the bar's ends
  const scrubRef = useRef();
  const seekFromEvent = (e) => { const r = scrubRef.current.getBoundingClientRect(); pb.seek(((e.clientX - r.left) / r.width) * duration); };
  const onScrubDown = (e) => { seekFromEvent(e); const mv = (ev) => seekFromEvent(ev); const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); }; window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up); };
  const fit = style && style.height === "100%";
  return html`<div class=${"pwrap" + (fit ? " fit" : "")} onClick=${() => qMenu && setQMenu(false)}><div class=${"player q" + (quality === "Auto" ? "auto" : effective.replace("p", ""))} style=${{ aspectRatio: ar, "--ar": { "9 / 16": 9 / 16, "1 / 1": 1 }[ar] || 16 / 9, ...(fit ? {} : style) }}>
    <div class="screen" onClick=${(e) => onClickVideo?.(e)} data-testid="screen">
      ${media ? html`<div style=${{ position: "absolute", inset: 0, overflow: "hidden", background: "#000", transform: `scale(${zoom})`, transformOrigin: "50% 40%", transition: zoomTransition ? "transform .4s cubic-bezier(.2,.8,.2,1)" : "none" }}>${media}</div>` : src ? (rotate || framing ? html`<div style=${{ position: "absolute", inset: 0, overflow: "hidden", background: "#000", transform: `scale(${zoom})`, transformOrigin: "50% 40%", transition: zoomTransition ? "transform .4s cubic-bezier(.2,.8,.2,1)" : "none" }}><div style=${{ position: "absolute", inset: 0, transform: framing ? `translate(${framing.x * 100}%, ${framing.y * 100}%) scale(${framing.scale})` : "none" }}><video ref=${videoRef} src=${src} playsInline preload="auto" onLoadedMetadata=${(e) => { const el = e.currentTarget; el.muted = !!muted; if (Math.abs(el.currentTime - srcTime()) > 0.1) { try { el.currentTime = srcTime(); } catch {} } if (pb.playing) el.play().catch(() => pb.setPlaying(false)); }} onError=${() => onVideoError?.()} style=${{ objectFit: videoFit, background: "#000", ...(turnedVideoStyle(rotate, aspect) || { position: "absolute", inset: 0, width: "100%", height: "100%", objectPosition: "50% 40%" }) }} /></div></div>` : html`<video ref=${videoRef} src=${src} playsInline preload="auto" onLoadedMetadata=${(e) => { const el = e.currentTarget; el.muted = !!muted; if (Math.abs(el.currentTime - srcTime()) > 0.1) { try { el.currentTime = srcTime(); } catch {} } if (pb.playing) el.play().catch(() => pb.setPlaying(false)); }} onError=${() => onVideoError?.()} style=${{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: videoFit, objectPosition: "50% 40%", background: "#000", transform: `scale(${zoom})`, transformOrigin: "50% 40%", transition: zoomTransition ? "transform .4s cubic-bezier(.2,.8,.2,1)" : "none" }} />`) : html`<div class="scene" style=${{ transform: `scale(${zoom})`, transformOrigin: "50% 40%", transition: "transform .4s cubic-bezier(.2,.8,.2,1)" }}>
        <div class="head" style=${{ transform: `translateX(calc(-50% + ${Math.sin(pb.time * 1.3) * 6}px))` }} />
        <div class="subject" style=${{ transform: `translateX(calc(-50% + ${Math.sin(pb.time * 1.3) * 4}px))` }} />
      </div>`}
      ${overlay}
      ${caption && !captionDrawn && html`<div class=${"cap " + captionLook}>${caption}</div>`}
      ${tools && html`<div class="tc mono">${fmtTime(pb.time, true)}<span class="q-badge">${effective}</span></div>`}
      ${switching && html`<div class="q-switch"><span class="dot brand pulse" />Switching to ${effective}</div>`}
            ${children}
    </div></div>
    ${showControls && html`<div class="controls">
      <button class="btn icon sm quiet" aria-label=${pb.playing ? "Pause" : "Play"} onClick=${pb.toggle}><${Icon} name=${pb.playing ? "pause" : "play"} /></button>
      <span class="mono t-small" style="min-width:40px">${fmtTime(pb.time)}</span>
      <div class="scrub" ref=${scrubRef} onPointerDown=${onScrubDown} role="slider" aria-label="Seek" aria-valuenow=${Math.round(pb.time)} aria-valuemax=${duration}>
        <div class="track" /><div class="fill" style=${{ width: "100%", transform: `scaleX(${pct / 100})`, transformOrigin: "0 50%", willChange: "transform" }} />
        ${marks.map((m) => html`<div key=${m.id} class=${"mark" + (m.x != null && m.y != null ? " pin" + (m.mine === false ? " client" : "") : "")} title=${(m.author ? m.author + ": " : "") + m.text} style=${{ left: Math.min(100, (m.time / duration) * 100) + "%" }} onPointerDown=${(e) => { e.stopPropagation(); onMark?.(m); }}>${m.x != null && m.y != null ? initials(m.author) : null}</div>`)}
        <div style=${{ position: "absolute", inset: 0, transform: `translateX(${pct}%)`, willChange: "transform", pointerEvents: "none" }}><div class="knob" style=${{ left: 0 }} /></div>
      </div>
      <span class="mono t-small muted" style="min-width:40px">${fmtTime(duration)}</span>
      ${tools && html`<div style="position:relative" onClick=${(e) => e.stopPropagation()}>
        <button class="pctl" id="quality" aria-haspopup="menu" aria-expanded=${qMenu} title="Preview quality" onClick=${() => setQMenu((m) => !m)}>${quality === "Auto" ? "Auto · " + effective : quality}</button>
        ${qMenu && html`<div class="menu qmenu" role="menu">${QUALITIES.map((q) => html`<button key=${q} role="menuitemradio" aria-checked=${q === quality} class=${"item" + (q === quality ? " on" : "")} data-q=${q} onClick=${() => pickQuality(q)}><${Icon} name=${q === quality ? "check" : "more"} />${q}${q === "Auto" ? html`<span class="muted t-small" style="margin-left:auto">best for you</span>` : q === "480p" ? html`<span class="muted t-small" style="margin-left:auto">fastest</span>` : null}</button>`)}</div>`}
      </div>`}
      ${tools && html`<button class="pctl icon" id="snapshot" aria-label="Take a snapshot" title="Snapshot this frame" onClick=${takeSnapshot}><${Icon} name="image" /></button>`}
    </div>`}
    ${snap && html`<${Modal} title=${"Snapshot at " + fmtTime(snap.time, true)} sub="A still of this exact frame." onClose=${() => setSnap(null)} wide footer=${html`<${Btn} kind="ghost" onClick=${() => setSnap(null)}>Close<//><${Btn} kind="secondary" icon="copy" id="snap-copy" onClick=${copySnap}>Copy image<//><${Btn} icon="download" id="snap-keep" onClick=${() => { const a = document.createElement("a"); a.href = snap.url; a.download = "frame-" + fmtTime(snap.time, true).replace(/[^0-9]+/g, "-") + ".png"; a.click(); toast("Frame saved to this computer", { icon: "check", tone: "brand" }); setSnap(null); }}>Save image<//>`}>
      <img id="snap-img" src=${snap.url} alt=${"Snapshot at " + fmtTime(snap.time)} style=${{ width: "100%", maxHeight: "60vh", objectFit: "contain", borderRadius: "var(--r-sm)", background: "#000" }} />
    <//>`}
  </div>`;
}
const Art = ({ art = "a", className = "", style }) => html`<div class=${"art " + art + " " + className} style=${style} />`;
// A real frame when we have one, the gradient art when we do not.
const Thumb = ({ src, art = "a" }) => (src ? html`<img class="art" src=${src} alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover;display:block" />` : html`<${Art} art=${art} />`);
const OriIcon = ({ o }) => html`<${Chip} tone="neutral" size="sm" style="background:rgba(0,0,0,.5);color:#fff">${o === "Portrait" ? "9:16" : o === "Square" ? "1:1" : "16:9"}<//>`;

const NavCtx = createContext({ route: "/login", go: () => {} });
const useNav = () => useContext(NavCtx);
const AppCtx = createContext({});
const useApp = () => useContext(AppCtx);

// Light by default. The switch sets data-theme and remembers it in this browser.
// Dark only. The old light theme is gone; these stay so nothing else has to change.
const readTheme = () => "dark";
const applyTheme = () => { document.documentElement.dataset.theme = "dark"; };
const ThemeBtn = ({ compact }) => { const { theme, setTheme } = useApp(); const dark = theme === "dark"; if (compact) return html`<${Btn} kind="quiet" icon=${dark ? "sun" : "moon"} id="theme-switch" aria-label=${dark ? "Switch to light mode" : "Switch to dark mode"} title=${dark ? "Light mode" : "Dark mode"} onClick=${() => setTheme(dark ? "light" : "dark")} />`; return html`<button class=${"mode" + (dark ? " dark" : "")} id="theme-switch" role="switch" aria-checked=${dark} aria-label=${dark ? "Switch to light mode" : "Switch to dark mode"} title=${dark ? "Light mode" : "Dark mode"} onClick=${() => setTheme(dark ? "light" : "dark")}><i><${Icon} name=${dark ? "moon" : "sun"} /></i></button>`; };

// Copies text; falls back to selecting it when the clipboard is blocked.
async function copyText(text, toast) { try { await navigator.clipboard.writeText(text); toast("Copied", { icon: "check", tone: "brand" }); } catch { toast("Press Cmd+C to copy: " + text, { ms: 5000 }); } }
export {
  React, useState, useEffect, useRef, useMemo, useCallback, useContext, createContext,
  h, html, fmtTime, fmtLen, fmtAgo, initials, Icon, ICONS, Btn, Toggle, Seg, Chip, Field, StatusChip,
  ToastCtx, ToastHost, useToast, Modal, useAsync, forgetPages, Skeleton, GridSkeleton, MasonrySkeleton, MoreMenu, EmptyState, ErrorState, Async,
  usePlayback, useLiveTime, Live, QUALITIES, drawFrame, Player, turnedVideoStyle, fitVideoStyle, Art, Thumb, OriIcon, readTheme, applyTheme, ThemeBtn, copyText,
  Masonry, Dropdown, NavCtx, useNav, AppCtx, useApp,
};

/** The favourite heart (Assets, Videos): outlined when off, filled when on. Rendrr's icon set names a thumbs-up
 *  "heart" (the Like in Community), so favourites draw their own. */
export function FavHeart({ on = false, size = 16 }) {
  return html`<svg class="i fav-heart" viewBox="0 0 24 24" width=${size} height=${size} aria-hidden="true"><path d="M12 20.3s-8-4.8-8-10.4A4.6 4.6 0 0 1 12 7.3a4.6 4.6 0 0 1 8 2.6c0 5.6-8 10.4-8 10.4z" fill=${on ? "currentColor" : "none"} stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" /></svg>`;
}
