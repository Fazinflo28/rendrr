/* ===================== /download ===================== */
// Get the Rendrr app: one page on app.rendrr.live with two cards in the middle, Mac and Windows, each with its logo,
// the newest version and a download button. The buttons point at the API's per-chip links (GET /download/:platform/:chip),
// which always serve the newest installer each platform's build put there. The API's own pages (/download/mac,
// /download/windows) stay as they are for older links. Public: anyone can open it, logged in or not.
import { useState, useEffect, html, Icon, useNav } from "./ui";
import { api } from "./api";
import { BASE } from "./http";
import { BrandLogo } from "./brandLogos";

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

function OsCard({ os, version, mine }) {
  const ready = version !== null;
  return html`<article class=${"dl-card" + (mine ? " mine" : "")} id=${"dl-" + os.id} data-os=${os.id}>
    ${mine && html`<span class="dl-mine">Your computer</span>`}
    <span class="dl-logo"><${BrandLogo} brand=${os.brand} size=${52} bare=${true} /></span>
    <h2 class="dl-name">${os.name}</h2>
    <p class="dl-ver">${version ? `Version ${version}` : ready ? os.note : "Coming soon"}</p>
    ${ready
      ? html`<a class="btn primary dl-btn" id=${"dl-" + os.id + "-btn"} href=${fileLink(os.id, os.main.chip)} download onClick=${(e) => openLink(e, fileLink(os.id, os.main.chip))}><${Icon} name="download" />${os.main.label}</a>
        <a class="link dl-alt" id=${"dl-" + os.id + "-alt"} href=${fileLink(os.id, os.alt.chip)} download onClick=${(e) => openLink(e, fileLink(os.id, os.alt.chip))}>${os.alt.label}</a>`
      : html`<button class="btn primary dl-btn" id=${"dl-" + os.id + "-btn"} disabled=${true}>Coming soon</button>`}
    ${ready && html`<details class="dl-steps"><summary>How to install<${Icon} name="down" size="14" /></summary><ol>${os.steps.map((s) => html`<li key=${s}>${s}</li>`)}</ol></details>`}
  </article>`;
}

export function DownloadPage() {
  const { go } = useNav();
  // undefined: still asking (or the API did not answer: the files are there, so the buttons stay on); null: no build yet.
  const [latest, setLatest] = useState({});
  useEffect(() => {
    let on = true;
    api.latestDesktop().then((all) => on && setLatest({ mac: all?.mac?.version ?? null, windows: all?.windows?.version ?? null })).catch(() => {});
    return () => { on = false; };
  }, []);
  const mine = thisComputer();
  return html`<div class="page download" id="download-page">
    <header class="dl-head">
      <h1 class="t-display">Download Rendrr</h1>
      <p class="dl-sub">Edit on your own computer. <b>Renders there are free.</b></p>
    </header>
    <div class="dl-cards">${OS.map((os) => html`<${OsCard} key=${os.id} os=${os} version=${latest[os.id]} mine=${mine === os.id} />`)}</div>
    <p class="t-small muted dl-foot">Or use Rendrr in your browser. <button type="button" class="link" id="dl-browser" onClick=${() => go("/explore")}>Open Rendrr</button></p>
  </div>`;
}
