/* ===================== /download ===================== */
// Get the Rendrr app: one page on app.rendrr.live with two cards in the middle, Mac and Windows, each with its logo,
// the newest version and a download button. The buttons point at the API's per-chip links (GET /download/:platform/:chip),
// which always serve the newest installer each platform's build put there. The API's own pages (/download/mac,
// /download/windows) stay as they are for older links. Public: anyone can open it, logged in or not.
import { useState, useEffect, html, Icon, useNav } from "./ui";
import { api } from "./api";
import { BASE } from "./http";
import { BrandLogo } from "./brandLogos";
import { AppIcon } from "./logo";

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

// One card: the big logo, the system it runs on, and the download button. The button always works: the API serves the
// newest installer whatever the version lookup says.
function OsCard({ os, version, mine }) {
  return html`<article class=${"dl2-card" + (mine ? " mine" : "")} id=${"dl-" + os.id} data-os=${os.id}>
    ${mine && html`<span class="dl2-mine">Your computer</span>`}
    <span class="dl2-logo"><${BrandLogo} brand=${os.brand} size=${64} bare=${true} /></span>
    <h2>${os.name}</h2>
    <p class="dl2-sub">${SUB[os.id]}</p>
    <a class="dl2-btn" id=${"dl-" + os.id + "-btn"} ...${dl(os.id, os.main.chip)}><${Icon} name="download" size="18" />${os.main.label}</a>
    <a class="dl2-alt" id=${"dl-" + os.id + "-alt"} ...${dl(os.id, os.alt.chip)}>${os.alt.label}</a>
    ${version ? html`<small class="dl2-ver">Version ${version}</small>` : null}
    <details class="dl2-how"><summary>How to install<${Icon} name="down" size="13" /></summary><ol>${os.steps.map((s) => html`<li key=${s}>${s}</li>`)}</ol></details>
  </article>`;
}

const STEPS = [
  ["download", "Install the app", "Open the file you downloaded and follow the steps."],
  ["user", "Log in", "Log in with your Rendrr account in your browser."],
  ["play", "Start editing with Rendrr", "Edit and render on your computer. No cloud minutes used."],
];

export function DownloadPage() {
  const { go } = useNav();
  const [latest, setLatest] = useState({});
  useEffect(() => {
    let on = true;
    api.latestDesktop().then((all) => on && setLatest({ mac: all?.mac?.version ?? null, windows: all?.windows?.version ?? null })).catch(() => {});
    return () => { on = false; };
  }, []);
  const mine = thisComputer();
  return html`<div class="page download dl2" id="download-page">
    <div class="dl2-ban"><${Icon} name="bolt" size="16" /><span>Edit unlimited videos on your local system, <b>totally free.</b> No cloud minutes used.</span></div>
    <header class="dl2-head">
      <span class="dl2-brand"><${AppIcon} size=${56} lime=${true} /><b>RENDRR</b></span>
      <h1>Download Rendrr</h1>
      <p>Get the desktop app for Mac or Windows.</p>
    </header>
    <div class="dl2-cards">${OS.map((os) => html`<${OsCard} key=${os.id} os=${os} version=${latest[os.id]} mine=${mine === os.id} />`)}</div>
    <ol class="dl2-steps">${STEPS.map(([ic, t, d], i) => html`<li key=${t}><span class="n">${i + 1}</span><${Icon} name=${ic} size="20" /><b>${t}</b><small>${d}</small></li>`)}</ol>
    <p class="dl2-foot">Or use Rendrr in your browser. <button type="button" class="link" id="dl-browser" onClick=${() => go("/explore")}>Open Rendrr</button></p>
  </div>`;
}
