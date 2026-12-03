/* ===================== /download ===================== */
// Get the Rendrr app: one page on app.rendrr.live with two cards in the middle, Mac and Windows, each with its logo,
// the newest version and a download button. The buttons point at the API's per-chip links (GET /download/:platform/:chip),
// which always serve the newest installer each platform's build put there. The API's own pages (/download/mac,
// /download/windows) stay as they are for older links. Public: anyone can open it, logged in or not.
import { useState, useEffect, html, Icon } from "./ui";
import { api } from "./api";
import { BASE } from "./http";
import { MI } from "./pricingIcons";

const OS = [
  {
    id: "mac", name: "Mac", brand: "apple", main: { chip: "apple", label: "Download for Mac" }, alt: { chip: "intel", label: "Intel Mac? Get that version" },
    note: "For Macs with an Apple chip (M1, M2, M3, M4).",
    steps: [
      "Open the file and drag Rendrr onto Applications.",
      "Open Rendrr. The first time, your Mac says it cannot check the app: click Done.",
      "Go to System Settings, Privacy & Security, and click Open Anyway next to Rendrr. Only once.",
      "Click Log in with your browser.",
    ],
  },
  {
    id: "windows", name: "Windows", brand: "windows", main: { chip: "x64", label: "Download for Windows" }, alt: { chip: "arm64", label: "Windows on Arm? Get that version" },
    note: "For Windows 10 and 11 PCs.",
    steps: [
      "Open the file. Rendrr installs and opens by itself.",
      "If Windows says it protected your PC, click More info, then Run anyway. Only once.",
      "Click Log in with your browser.",
    ],
  },
];

/** The computer this browser is on: "windows", "mac" or null (a phone or something else). */
export function thisComputer(ua = typeof navigator !== "undefined" ? navigator.userAgent : "") {
  if (/Windows/i.test(ua)) return "windows";
  if (/Macintosh|Mac OS X/i.test(ua) && !/iPhone|iPad|iPod/i.test(ua)) return "mac";
  return null;
}

/** The link that downloads the newest installer for one chip. */
export const fileLink = (os, chip) => `${BASE}/download/${os}/${chip}`;

// Inside the Rendrr app itself, a download opens in the computer's browser (the app window does not save files).
function openLink(e, url) {
  const d = typeof window !== "undefined" ? window.rendrrDesktop : null;
  if (d?.openInBrowser) { e.preventDefault(); d.openInBrowser(url); }
}

const SUB = { mac: "macOS 12 or later · Apple silicon and Intel", windows: "Windows 10 or 11 · 64-bit" };
const dl = (os, chip) => ({ href: fileLink(os, chip), download: true, onClick: (e) => openLink(e, fileLink(os, chip)) });
// The mock's own Apple and Windows marks.
const MARK = {
  mac: html`<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.37 12.7c-.02-2.3 1.88-3.4 1.97-3.46-1.07-1.57-2.74-1.78-3.33-1.8-1.42-.14-2.77.83-3.49.83-.72 0-1.83-.81-3.01-.79-1.55.02-2.98.9-3.78 2.29-1.61 2.8-.41 6.94 1.16 9.21.77 1.11 1.68 2.36 2.88 2.31 1.16-.05 1.6-.75 2.99-.75 1.4 0 1.79.75 3.01.73 1.24-.02 2.03-1.13 2.79-2.25.88-1.29 1.24-2.53 1.26-2.6-.03-.01-2.42-.93-2.45-3.72zM14.08 5.95c.64-.77 1.07-1.85.95-2.92-.92.04-2.03.61-2.69 1.38-.59.68-1.11 1.77-.97 2.82 1.03.08 2.07-.52 2.71-1.28z" /></svg>`,
  windows: html`<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 5.1 10.4 4v7.2H3zm0 13.8 7.4 1.1v-7.1H3zm8.3 1.2L21 21.5v-8.6h-9.7zm0-16.2v7.3H21V2.5z" /></svg>`,
};

// One card, as in the mock: the big mark, the system it runs on, and the download button. Under it, the other chip's
// installer, the newest version and how to install. The button always works: the API serves the newest installer.
function OsCard({ os, version, mine }) {
  return html`<article class=${"dl2-c" + (mine ? " mine" : "")} id=${"dl-" + os.id} data-os=${os.id}>
    ${mine && html`<span class="dl2-mine">Your computer</span>`}
    <span class="dl2-os">${MARK[os.id]}</span>
    <div class="dl2-v"><b>${os.name}</b><small>${SUB[os.id]}</small></div>
    <a class="dl2-b" id=${"dl-" + os.id + "-btn"} ...${dl(os.id, os.main.chip)}><${Icon} name="download" size="18" />${os.main.label}</a>
    <a class="dl2-alt" id=${"dl-" + os.id + "-alt"} ...${dl(os.id, os.alt.chip)}>${os.alt.label}</a>
    ${version ? html`<small class="dl2-ver">Version ${version}</small>` : null}
    <details class="dl2-how"><summary>How to install<${Icon} name="down" size="13" /></summary><ol>${os.steps.map((s) => html`<li key=${s}>${s}</li>`)}</ol></details>
  </article>`;
}

const STEPS = [
  ["Install the app", "Open the file and follow the installer."],
  ["Log in", "Use your Rendrr account."],
  ["Start editing with Rendrr", "Edit from Claude or ChatGPT. Renders run on your computer."],
];

export function DownloadPage() {
  const [latest, setLatest] = useState({});
  useEffect(() => {
    let on = true;
    api.latestDesktop().then((all) => on && setLatest({ mac: all?.mac?.version ?? null, windows: all?.windows?.version ?? null })).catch(() => {});
    return () => { on = false; };
  }, []);
  const mine = thisComputer();
  return html`<div class="page dl2" id="download-page">
    <h1 class="sr-only">Download Rendrr for Mac or Windows</h1>
    <div class="dl2-ban"><${MI} n="bolt" /><span><b>Edit unlimited videos on your local system, totally free.</b> No cloud minutes used.</span></div>
    <div class="dl2-brand"><img src="/brand/rendrr-icon.webp" alt="" width="104" height="104" /><span>Rendrr</span></div>
    <div class="dl2-g">${OS.map((os) => html`<${OsCard} key=${os.id} os=${os} version=${latest[os.id]} mine=${mine === os.id} />`)}</div>
    <ol class="dl2-st">${STEPS.map(([t, d], i) => html`<li key=${t}><em>${i + 1}</em><b>${t}</b><small>${d}</small></li>`)}</ol>
  </div>`;
}
