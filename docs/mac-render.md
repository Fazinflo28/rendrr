# Renders on the user's Mac or Windows PC

While Rendrr for Mac or Rendrr for Windows is open, signed in and able to render, previews, finals and samples are made
on that computer. (Inside Rendrr the computer is "mac" whichever it is: task keys, `Render.made.on`; the app's ping,
the claim, `Render.made`, `delivery` and `Video.macOriginal` carry `platform: "mac" | "windows"`, and every text says
"Mac" or "PC" by it: `packages/shared/src/where.ts` `machineWord`, `desktopAppName`.) When the Mac cannot take a
render it was given, Rendrr's cloud server makes it as before, and the AI's answer says so (tell the user "Switching to
the cloud server"). Nothing ever waits on a Mac that has gone.

**Hard rule: the cloud only with the user's yes.** With no computer able to render (the app closed, or open but unable),
the AI's render tools (render_preview, render_final, render_samples, create_storyboard) render nothing: the answer
asks the AI to ask the user, and the AI calls again with `useCloud: true` only after the yes (`apps/api/src/services/
macExport.ts` `pickTarget`). The ask is kept 30 min (`mac:cloudask:<user>`) so the Rendrr card in the chat shows an
Allow cloud button (it sends the user's yes to the chat); the card's own Render preview asks the same way. The web
app's Export window is the user's own press and renders as before. After 2 renders in a row the computer could not
make (`mac:fails:<user>`, 1 hour, `MAC_FAILS_TO_CLOUD`), renders go to the cloud by themselves and the AI tells the
user; passing `device` with the computer's name tries it again, and one it makes starts the count again.

## Who does what

- **Cloud worker** (`apps/worker/src/jobs/render.ts`): prepares the render as always (footage, graphics recording, the
  person's cut-out, stabilizing, the sound's loudness), then builds the encode's FFmpeg runs with the Mac's own thread
  count and hands them over (`lib/macTask.ts`: every path made relative to the job's folder; files from storage go
  by their key, small generated ones inline, larger ones under `mac/<render>/`, the caption fonts under `mac/fonts/`).
  It waits: not taken in 20 s, quiet for 60 s, or failed: it makes the render itself (`plan.operations` says why).
- **Task protocol** (`packages/core/src/macRender.ts`, Redis): create, list, claim (once), report (progress, stop),
  done (every output's size), failed. Reports carry a per-task token only the claiming Mac gets.
- **API** (`apps/api/src/routes/macRender.ts`): `GET /desktop/tasks` and `POST /desktop/tasks/:id/claim` (signed in);
  `POST /desktop/tasks/:id/progress|done|failed` (task token). The Mac app's ping says what it can render
  (`render: { protocol, ready, enabled, busy, cpus, have, ffmpeg }`).
- **Mac app** (`desktop/render.js`, plain Node): checks a task (names inside its folder, no absolute path, protocol or
  `..` in arguments or the graph, https links), fetches files (footage cached in `~/Library/Caches/Rendrr`, 20 GB),
  runs FFmpeg in a fresh folder, reports every second, uploads to the render's own key, keeps a final in Downloads.
  `main.js` runs one task at a time; the web app (`app.js` `useMacRenders`) takes the next waiting one every 3 s.
- **FFmpeg**: a static build per chip in the app's Resources (`.github/workflows/desktop-mac.yml` downloads it,
  `scripts/check-ffmpeg.js` checks it, `test/render.test.js` renders with it on the Mac build machine). GPL, ffmpeg.org.

## Originals that stay on the Mac

Footage added in the Mac app keeps its original there: the web app (`local.ts` `keepOnMac`) asks the app to remember
the file it was given (`rendrrDesktop.keepOriginal`, the path from the dropped or picked file only), the app reads what
it is (`render.probeFile`: size, picture, rotation, frame rate, sound, HDR) and keeps `{video: path, size, mtime}` in
`originals.json`; Rendrr stores only the description (`POST /videos/:id/mac-original`, `Video.macOriginal`, no path).
A final then needs no upload while that Mac is open and renders (`services/render.ts` `originalOnMac`): the worker plans
from the preview copy at the original's size and hands the Mac a `local` input (`{videoId, size}`), stabilizing included;
the app links its file in, or fails with "moved, renamed or changed". Nothing in the cloud can make that final: if the
Mac goes, it fails with "need-original" and the original is asked for once, as before.

FFmpeg 7 and later read a graph file with `-/filter_complex` (FFmpeg 9 dropped `-filter_complex_script`): the app
adapts the cloud's runs to its own FFmpeg (`render.adaptArgs`).

## Several computers on one account

One account can be open on several computers at once (Macs and Windows PCs). Each app has its own id
(`desktop/main.js`, `device.json` in its data; the web app sends it with the ping, the task list, the claim, the
finals queue and kept originals; an older app is known as `name:<its name>`). Redis keeps each computer's last ping
(`mac:devices:<user>`, `noteMacDevice`, `macDevices`); `/desktop/status` lists every one online (`devices`) with the
main one on top.

Which computer renders (`apps/api/src/services/macExport.ts` `pickTarget`): the one keeping the footage's original;
else the one the user picked (`mac:choice:<user>`, 6 hours: `device` on render_preview, render_final and
render_samples, the Export window's "Render on", Settings' "Ask each time / a computer / Rendrr's cloud"); else the
only one that can render; else, with two or more, the tool renders nothing and tells the AI to ask the user which
(their names, or "cloud"). The pick is stored on the render (`Render.target`); the worker hands the task to that
computer alone (`MacTaskSpec.deviceId`: other computers neither list nor claim it), and with no pick to the free one
with the most cores. A final made in the cloud is saved by the computer it is for. Tests:
`apps/api/test/mac-devices.test.ts`.

## Windows

The same app and protocol. The Windows build bundles FFmpeg from BtbN/FFmpeg-Builds (`ffmpeg.exe` in Resources);
`render.js` links files with hard links (symbolic links need Developer Mode), copies the caption fonts, names an
original on another drive by its path, and also refuses drive (`C:`) and network (`\\\\server`) paths in a task.

## Where it says so

`Render.made` (`{ on: "mac" | "cloud", device, why }`), the live progress (`on`, `device`), and `packages/shared/src/where.ts`
for every text: the editor's Export window, Settings > Where renders run (with the Mac app's on/off switch), the
Claude card's chip, and the AI's tool answers.

## Turning it off

In the Mac app: Settings > Where renders run > Render on this Mac. On the server: `MAC_RENDER=off`.

## Tests

`desktop/test/render.test.js` (the Mac's code against a stand-in Rendrr), `apps/api/test/mac-render.test.ts` (worker,
API, storage and the Mac's code end to end; the Mac's file matches the cloud's own render), `apps/api/test/mac-export.test.ts`,
`apps/api/test/mac-original.test.ts`, `apps/web/demo/render-where.mjs`, `apps/mcp/test/app-browser.mjs`, `packages/shared/test/where.test.ts`.
