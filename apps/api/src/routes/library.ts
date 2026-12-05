import { AppError, deleteObjects, deletePrefix, drive, enqueue, env, features, headObject, notFound, redis, signGet, signPut, type ProxyJob, type AnalyzeJob, type LinkJob, encrypt } from "@rendrr/core";
import { prisma, type Video } from "@rendrr/db";
import { breakdownAsText, BUSY_STATUSES, deviceName, macOriginalOf, DAY_MS, DriveAddInput, DriveFolderImportInput, LIBRARY_FOLDER_MAX_DEPTH, FolderProjectInput, LibraryFolderInput, LibraryFolderPatchInput, MoveVideosInput, LocalCompleteInput, LocalFilesInput, LocalProgressInput, PREFIX, PREVIEW_RETENTION_DAYS, ReconnectInput, SampleAddInput, VideoPatchInput, fmtSize, orientationOf, type Breakdown, type Transcript, type VideoKind } from "@rendrr/shared";
import { createHmac } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { isWebOrigin } from "../origins";
import { authenticate } from "../auth";
import { projectOut, videoOut } from "../serialize";
import { purgeProjectFiles } from "../services/projects";
import { deviceIdOf } from "../services/macExport";
import { DRIVE_SYNC_FRESH_MS, driveConn, importDriveFolder, linkDriveFile, newFolder, rememberRemoved, resyncLibraryFolder, syncDriveFolder, syncStaleDriveFolders } from "../services/driveLibrary";
import { createLibraryFolder, deleteLibraryFolder, folderTree, libraryFolderFull, libraryFolderOut, listLibraryFolders, moveVideos, ownLibraryFolder, projectFromLibraryFolder, updateLibraryFolder } from "../services/libraryFolders";
import { assertMayAddFootage } from "../services/billing";
import { deleteVideoForGood } from "../services/deleting";
import { LINK_REFERENCE_ONLY, referenceFromLink } from "../services/footage";

/** The folder new videos go in: the user's own, or none. */
async function intoFolder(userId: string, id?: string | null): Promise<string | null> {
  return id ? (await ownLibraryFolder(userId, id)).id : null;
}

const ART = ["c", "d", "e", "f", "a", "b"];
const randomArt = () => ART[Math.floor(Math.random() * ART.length)];
const stripExt = (n: string) => n.replace(/\.[^.]+$/, "");
const framesPrefix = (v: { userId: string; id: string }) => `${PREFIX.frames}${v.userId}/${v.id}/`;

async function ownedVideo(userId: string, id: string): Promise<Video> {
  const v = await prisma.video.findUnique({ where: { id } });
  if (!v || v.userId !== userId) throw notFound("That video is not in your library any more.");
  return v;
}

const DRIVE_OFF = "Google Drive is not set up on Rendrr yet. Add videos from your computer for now.";

// OAuth state: who started the flow, which web page to report back to, when. Signed, valid 15 minutes.
const stateSecret = () => env().ENCRYPTION_KEY || "dev";
const stateSig = (body: string) => createHmac("sha256", stateSecret()).update(body).digest("base64url").slice(0, 22);
const signState = (userId: string, origin: string) => {
  const body = `${userId}.${Date.now().toString(36)}.${Buffer.from(origin).toString("base64url")}`;
  return `${body}.${stateSig(body)}`;
};
const readState = (s: string) => {
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  const [u, n, o, sig] = parts;
  if (sig !== stateSig(`${u}.${n}.${o}`) || Date.now() - parseInt(n, 36) > 15 * 60_000) return null;
  return { userId: u, origin: Buffer.from(o, "base64url").toString("utf8") };
};
// Where the consent reports back: the calling page only when it is one of the web app's own addresses (else anyone
// could start a consent with their own page as the origin and have a victim's Google code sent there).
const webOrigin = (req: { headers: Record<string, unknown> }) => {
  const o = String(req.headers.origin || "").replace(/\/$/, "");
  if (o && isWebOrigin(o)) return o;
  const own = String(env().PUBLIC_WEB_URL || "").replace(/\/$/, "");
  return /^https?:\/\/[a-z0-9.:-]+$/i.test(own) ? own : "";
};

export { webOrigin as driveWebOrigin };

export default async function library(app: FastifyInstance) {
  // Google redirects the popup here after consent. This page does not finish the connection itself: it hands the
  // code to the Rendrr tab that opened it (or, without one, to the web app's /drive-done page), which finishes it with
  // the user's own login (POST /drive/complete). A consent link sent by someone else can never attach your Drive to
  // their account: the account that finishes must be the one that started.
  app.get("/drive/callback", async (req, reply) => {
    const q = req.query as { code?: string; state?: string; error?: string };
    const st = q.state ? readState(q.state) : null;
    const page = (body: string) => reply.type("text/html").header("cache-control", "no-store").header("referrer-policy", "no-referrer")
      .send(`<!doctype html><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1"><title>Rendrr</title><meta name=color-scheme content=dark><body style="margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;background:#0b0c0d;color:#a3a4a7;font:400 15px/1.5 Inter,system-ui,sans-serif;text-align:center"><style>h1{margin:8px 0 0;font-size:22px;line-height:28px;font-weight:600;color:#f7f7f8}p{margin:0}</style><div style="width:min(440px,100%);box-sizing:border-box;padding:32px;border-radius:20px;background:#141518;border:1px solid rgba(255,255,255,.08);display:flex;flex-direction:column;align-items:center;gap:12px"><svg width="56" height="56" viewBox="0 0 1000 1000" role="img" aria-label="Rendrr"><rect width="1000" height="1000" rx="200" fill="#0b0c0e"/><path transform="translate(45.14 23.69) scale(0.95358)" fill="#bde815" d="M201.2 896.9C213 893.6 242.8 880.4 256.5 872.3C258.1 871.3 262.9 868.6 267 866.2C271.1 863.9 275.2 861.5 276 861C276.8 860.5 282 857.3 287.5 853.9C303.2 844.2 319.1 833.9 356.8 809.3C365.4 803.6 374.1 798 376 796.8C384.8 791.3 386.9 790 393.7 785.6C397.7 783.1 401.2 781 401.5 781C401.9 781 404.5 779.5 407.3 777.6C419.3 769.8 453.9 751.8 468 746C473.2 743.8 482.9 740.4 489.5 738.3C500.8 734.8 502.3 734.6 515 734.5C530.5 734.5 536.5 735.9 544.2 741.5C550.5 746.1 552.2 748.9 552.5 755.3C553.2 768.3 545.7 788.2 532.9 807C524.6 819.3 523.8 821.4 526.2 823.8C527.1 824.7 554 825 641 825C770 825 756.7 826 759.6 816.3C763 805.2 770.4 779.9 772.5 772C782.3 735.7 790.5 702.5 792.6 691.5C793.3 687.6 794.6 681.4 795.4 677.5C797 670 797.5 667.1 798.5 660C798.8 657.5 799.3 654.4 799.5 653C799.7 651.6 800.2 648.2 800.5 645.4C800.8 642.6 801.3 639.3 801.5 638C802.1 634.7 803 628.6 803.5 624.2C804.1 618.9 804.1 577 803.5 574C803.3 572.7 802.8 569.8 802.4 567.5C801.5 561.3 797.2 549.1 793.7 543C782.2 522.7 762 516.7 729.7 523.9C722.3 525.6 714.5 527.6 712.4 528.3C710.2 529.1 704.5 531.2 699.5 533C694.5 534.8 690 536.6 689.5 537C689 537.4 687.4 538.1 686.1 538.5C679 540.7 629.9 565.1 614 574.3C612.1 575.5 607.4 578 603.5 580.1C599.6 582.1 594.9 584.7 593 585.8C591.1 587 587.4 589.1 584.9 590.4C582.4 591.7 576.2 595.4 571.2 598.4C566.2 601.5 561.8 604 561.5 604C561.2 604 559.2 605.1 557 606.5C554.8 607.9 550.4 610.4 547.3 612.2C538.7 616.9 538.3 617.1 528 623.2C522.8 626.3 516.9 629.6 514.9 630.6C506.2 635.1 498.9 639.1 491.5 643.3C487.1 645.8 479.2 650.1 474 652.8C468.8 655.5 460.3 660 455.2 662.9C450.2 665.7 445.8 668 445.5 668C445.2 668 439.4 670.6 432.7 673.9C419.7 680.1 413.2 682.6 412.3 681.6C411.4 680.7 414.9 677.2 417.4 676.4C418.5 676 421.7 674.2 424.5 672.4C427.2 670.5 430 669 430.6 669C431.2 669 433 668 434.6 666.8C437.4 664.6 444.3 660.6 454.5 655.5C459.8 652.9 465.7 649.5 471.2 646.2C475.2 643.8 480.6 640.8 488.5 636.5C491.8 634.7 498.2 631.1 502.8 628.6C507.3 626.1 511.3 624 511.6 624C511.9 624 514.1 622.6 516.5 621C518.9 619.4 521.1 618 521.5 618C521.8 618 524.6 616.4 527.6 614.5C530.6 612.6 533.3 611 533.6 611C533.8 611 538.3 608.3 543.6 605C548.8 601.6 553.8 598.6 554.8 598.3C555.7 597.9 559.4 595.8 563 593.5C566.6 591.2 573.8 586.8 579.1 583.7C584.4 580.6 597.5 572.2 608.1 565.2C707.4 499.4 769.1 434.4 794.6 368.6C798 359.9 803.4 340.6 804.7 333C805 331.1 805.4 328.4 805.7 327C806.9 319.8 806.7 280 805.4 272.5C801.5 250.1 788.7 211 782.1 201C781.2 199.6 779.8 197.2 779 195.5C775.8 188.7 763.4 171.5 755.9 163.5C736.3 142.5 720.9 131.4 695 119.7C680.5 113.1 651.1 105.2 635 103.4C632 103.1 628.4 102.6 627 102.3C622.6 101.3 556.8 101.1 548 102C543.3 102.5 536.8 103.2 533.5 103.5C530.2 103.8 526.1 104.3 524.5 104.5C522.9 104.7 519.3 105.2 516.6 105.5C513.9 105.8 511.4 106.3 511.1 106.4C510.8 106.6 508.5 107.1 506 107.4C503.5 107.7 500.5 108.2 499.4 108.4C498.2 108.6 495.5 109.1 493.4 109.5C485.5 110.7 483.3 111.1 475.7 113.1C471.4 114.2 464 115.9 459.2 116.9C425.3 124.2 350 148.2 327.5 159C326.4 159.5 319.2 162.5 311.5 165.6C297.3 171.2 294 172.7 281.5 178.5C277.6 180.3 273.6 182.1 272.4 182.4C271.3 182.7 269.1 184.3 267.6 185.9L264.9 188.7 L265 233.6C265 258.3 265.2 296.7 265.5 319C265.8 341.3 266.2 384.5 266.5 415C266.8 445.5 267.2 489.4 267.5 512.5C267.8 535.6 268.1 560.8 268.1 568.4C268.2 576.1 268.4 583 268.7 583.7C270.2 587.5 274.3 584.2 304 554.7C338.6 520.3 362.7 498.8 395.4 473C415 457.5 458.4 427.5 469.9 421.3C472.3 420.1 474.8 418.6 475.4 418.1C478.8 415.3 500.9 405 503.5 405L506.5 405.1 L504.2 406.8C502.9 407.7 500.2 409.9 498.2 411.6C494.9 414.4 485.8 420.8 473 429.4C464.4 435.2 437.4 455.4 427 463.8C298.7 568.1 192.7 696.9 160.4 787.8C156.1 800 150.5 821 149.2 829.9C148.4 835.6 148.4 862.7 149.2 869.6C150.5 880.3 160.9 895.1 169 897.7C174.6 899.5 193.4 899 201.2 896.9Z"/></svg>${body}</div>`);
    if (q.error || !q.code || !q.state || !st?.origin) return page("<h1>That did not work</h1><p>Google Drive was not connected. You can close this window and try again.</p>");
    const msg = JSON.stringify({ rendrrDrive: true, code: q.code, state: q.state }).replace(/</g, "\\u003c");
    const origin = JSON.stringify(st.origin);
    const done = JSON.stringify(`${st.origin}/drive-done?code=${encodeURIComponent(q.code)}&state=${encodeURIComponent(q.state)}`);
    return reply.type("text/html").header("cache-control", "no-store").header("referrer-policy", "no-referrer").send(`<!doctype html><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1"><title>Rendrr</title><meta name=color-scheme content=dark><style>@keyframes s{to{transform:rotate(360deg)}}</style><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0c0d"><span role="status" aria-label="Connecting Google Drive" style="width:34px;height:34px;border-radius:50%;border:3px solid rgba(255,255,255,.1);border-top-color:#bde815;animation:s .8s linear infinite"></span><script>try{if(window.opener&&!window.opener.closed){window.opener.postMessage(${msg},${origin});setTimeout(function(){window.close()},800)}else{location.replace(${done})}}catch(e){location.replace(${done})}</script>`);
  });

  app.register(async (a) => {
    a.addHook("preHandler", authenticate);

    // ---------------- library ----------------
    a.get("/videos", async (req) => {
      const vs = await prisma.video.findMany({ where: { userId: req.user!.id, kind: { not: "canvas" }, deletedAt: null }, orderBy: { createdAt: "desc" } }); // the Trash is listed apart
      return Promise.all(vs.map(videoOut));
    });

    a.get("/videos/:id", async (req) => {
      const v = await ownedVideo(req.user!.id, (req.params as { id: string }).id);
      const an = await prisma.footageAnalysis.findUnique({ where: { videoId: v.id } });
      let driveFile = null;
      if (v.source === "drive" && v.driveFileId) {
        const conn = await prisma.driveConnection.findUnique({ where: { userId: v.userId } });
        const f = await Promise.race([drive.getFile(v.userId, v.driveFileId, !conn || conn.stub).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 3000))]);
        const folder = f ? await Promise.race([drive.folderName(v.userId, f.folderId, !conn || conn.stub).catch(() => "Google Drive"), new Promise<string>((r) => setTimeout(() => r("Google Drive"), 2000))]) : "My Drive";
        driveFile = f ? { id: f.id, name: f.name, size: fmtSize(f.sizeBytes), seconds: f.seconds, date: f.date, folder, webViewLink: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view` } : { id: v.driveFileId, folder, webViewLink: `https://drive.google.com/file/d/${v.driveFileId}/view` };
      }
      const keyFrames = await Promise.all(((an?.keyFrames as { t: number; key: string }[]) || []).slice(0, 5).map(async (k, i) => ({ t: k.t, art: ["a", "b", "c", "d", "e"][i % 5], url: await signGet(k.key, 3600) })));
      // What the AI reads instead of watching: the breakdown as text, plus its contact sheets.
      const b0 = an?.breakdown as unknown as Breakdown | null;
      const b = b0?.v ? { ...b0, video: { ...b0.video, name: v.name, kind: v.kind as VideoKind } } : null;
      const breakdown = b ? {
        pacing: b.pacing, hook: b.hook, shots: b.shots, beat: b.audio.beat ? { bpm: b.audio.beat.bpm, confidence: b.audio.beat.confidence } : null, musicLikely: b.audio.musicLikely,
        frames: { interval: b.frames.interval, count: b.frames.count },
        sheets: await Promise.all(b.frames.sheets.map(async (s) => ({ from: s.from, to: s.to, times: s.times, cols: s.cols, rows: s.rows, url: await signGet(s.key, 3600) }))),
        text: breakdownAsText(b),
      } : null;
      return {
        ...(await videoOut(v)), driveFile,
        transcript: (an?.transcript as unknown as Transcript) || [],
        sceneCuts: (an?.sceneCuts as number[]) || [],
        silences: an?.silences || [],
        keyFrames,
        proxyUrl: v.proxyKey && v.status !== "expired" ? await signGet(v.proxyKey, 6 * 3600) : null,
        transcriber: an?.transcriber,
        breakdown,
      };
    });

    // Rename, switch between footage and reference (a video whose style to copy), or move it to a folder (null: out).
    a.patch("/videos/:id", async (req) => {
      const v = await ownedVideo(req.user!.id, (req.params as { id: string }).id);
      const b = VideoPatchInput.parse(req.body);
      // A reference from a YouTube, TikTok or Instagram link stays a reference.
      if (v.linkUrl && b.kind && b.kind !== "reference") throw new AppError(LINK_REFERENCE_ONLY, 400, "link-reference-only");
      const folder = b.libraryFolderId !== undefined ? { libraryFolderId: await intoFolder(v.userId, b.libraryFolderId) } : {};
      return videoOut(await prisma.video.update({ where: { id: v.id }, data: { ...(b.kind ? { kind: b.kind } : {}), ...(b.name ? { name: b.name } : {}), ...folder } }));
    });

    // ---------------- library folders: videos of one kind together; a whole folder to a new edit ----------------
    a.get("/library/folders", async (req) => {
      // Folders linked to Google Drive not looked at for a couple of minutes: brought up to date in the background (the
      // Library asks again a moment later; its own sync of the open folder says what came in).
      const userId = req.user!.id;
      if (await redis().set(`drive-look:${userId}`, "1", "PX", 60_000, "NX").catch(() => null)) {
        void syncStaleDriveFolders({ userId, age: DRIVE_SYNC_FRESH_MS, limit: 10 }).catch((e) => req.log.warn({ err: e }, "drive sync"));
      }
      return listLibraryFolders(userId);
    });
    // A folder imported from Google Drive brought up to date now: new videos put there come in.
    a.post("/library/folders/:id/sync", async (req) => {
      const r = await syncDriveFolder(req.user!.id, (req.params as { id: string }).id);
      return { ...r, folder: await libraryFolderFull(req.user!.id, r.folderId) };
    });
    // Resync from the folder's page: links a folder filled from Drive to its Drive folder if it is not yet, syncs it,
    // and makes its expired previews again.
    a.post("/library/folders/:id/resync", async (req) => {
      const r = await resyncLibraryFolder(req.user!.id, (req.params as { id: string }).id);
      return { ...r, folder: await libraryFolderFull(req.user!.id, r.folderId) };
    });
    // parentId: a subfolder inside that folder.
    a.post("/library/folders", async (req) => {
      const b = LibraryFolderInput.parse(req.body);
      return libraryFolderFull(req.user!.id, (await createLibraryFolder(req.user!.id, b.name, b.parentId)).id);
    });
    // Rename, or move inside another folder (parentId null: to the top).
    a.patch("/library/folders/:id", async (req) => {
      const f = await updateLibraryFolder(req.user!.id, (req.params as { id: string }).id, LibraryFolderPatchInput.parse(req.body));
      return libraryFolderFull(req.user!.id, f.id);
    });
    a.delete("/library/folders/:id", async (req) => deleteLibraryFolder(req.user!.id, (req.params as { id: string }).id));
    a.post("/videos/move", async (req) => {
      const b = MoveVideosInput.parse(req.body);
      const r = await moveVideos(req.user!.id, b.videoIds, b.libraryFolderId);
      return { moved: r.moved, folder: r.folder ? await libraryFolderFull(req.user!.id, r.folder.id) : null };
    });
    // Every ready video in the folder, in name order, as one new edit. Videos not ready yet and references are left
    // out and named.
    a.post("/library/folders/:id/project", async (req) => {
      const b = FolderProjectInput.parse(req.body ?? {});
      const r = await projectFromLibraryFolder(req.user!.id, (req.params as { id: string }).id, b);
      return { project: projectOut(r.project), videos: r.videos.length, subfolders: r.subfolders, skipped: r.skipped };
    });

    a.post("/videos/:id/retry", async (req) => {
      const v = await ownedVideo(req.user!.id, (req.params as { id: string }).id);
      // Rendrr has the raw (Drive, a sample, footage brought in from the chat): the preview is made again from it.
      // Only from a state no job is working on: a double click, or Retry while it is already being made, would run the
      // job twice (two previews on the same files, two paid transcriptions). The status change is the claim.
      const idle = { id: v.id, status: { notIn: BUSY_STATUSES } };
      if (v.linkUrl && !v.sourceKey && v.linkExpiresAt) {
        // A reference from a link that never downloaded (the site refused, a time limit): the download is tried again.
        const won = await prisma.video.updateMany({ where: idle, data: { status: "linking", progress: 0, step: 1, error: null } });
        if (won.count) await enqueue<LinkJob>("test", { kind: "link", videoId: v.id, named: true }, { attempts: 1, removeOnComplete: true, removeOnFail: 100 });
      } else if (v.source === "drive" || v.sample || (v.source === "upload" && v.sourceKey)) {
        const won = await prisma.video.updateMany({ where: idle, data: { status: v.sample ? "previewing" : "linking", progress: 0, step: null, error: null } });
        if (won.count) await enqueue<ProxyJob>("proxy", { videoId: v.id });
      } else if (v.proxyKey && v.audioKey) {
        const won = await prisma.video.updateMany({ where: idle, data: { status: "processing", step: 0, error: null } });
        if (won.count) await enqueue<AnalyzeJob>("analyze", { videoId: v.id });
      } else {
        await prisma.video.update({ where: { id: v.id }, data: { status: "previewing", progress: 0, error: null } });
      }
      return videoOut(await prisma.video.findUniqueOrThrow({ where: { id: v.id } }));
    });

    // ?edits=delete: the edits made from it go too (the app asks first, naming them). Without it, footage in use stays.
    a.delete("/videos/:id", async (req) => {
      const v = await ownedVideo(req.user!.id, (req.params as { id: string }).id);
      await deleteVideoForGood(v, (req.query as { edits?: string }).edits === "delete");
      return { ok: true };
    });

    a.post("/videos/drive", async (req) => {
      const { fileIds, kind, libraryFolderId } = DriveAddInput.parse(req.body);
      const userId = req.user!.id;
      const conn = await driveConn(userId);
      const inFolder = await intoFolder(userId, libraryFolderId);
      // Billing: room for new footage (each file's length is checked again when it is processed).
      await assertMayAddFootage(userId, 0);
      const out: Video[] = [];
      for (const fid of Array.from(new Set(fileIds))) {
        const f = await drive.getFile(userId, fid, conn.stub);
        if (!f) continue;
        // Already linked, or in the Trash: that video (brought back, into the folder it was picked into), not a copy.
        const have = await prisma.video.findFirst({ where: { userId, source: "drive", driveFileId: f.id, status: { not: "missing" } }, orderBy: { deletedAt: { sort: "asc", nulls: "first" } } });
        if (have) { out.push(await prisma.video.update({ where: { id: have.id }, data: { deletedAt: null, ...(inFolder ? { libraryFolderId: inFolder } : {}) } })); continue; }
        out.push(await linkDriveFile(userId, f, { stub: conn.stub, kind, libraryFolderId: inFolder }));
      }
      if (!out.length) throw new AppError("Pick at least one video.", 400);
      return Promise.all(out.map(videoOut));
    });

    // A reference from a YouTube, TikTok or Instagram link (the Library's Link tab): downloaded by Rendrr's server and
    // kept as a private reference only, deleted for good after LINK_KEEP_DAYS (services/footage.ts referenceFromLink).
    a.post("/videos/link", async (req) => {
      const b = (req.body ?? {}) as { url?: unknown; libraryFolderId?: unknown; name?: unknown };
      if (typeof b.url !== "string" || b.url.length > 2000) throw new AppError("Paste a YouTube, TikTok or Instagram video link.", 400, "bad-footage");
      const folder = typeof b.libraryFolderId === "string" && b.libraryFolderId ? b.libraryFolderId : null;
      const v = await referenceFromLink(req.user!.id, b.url, { libraryFolder: folder, name: typeof b.name === "string" ? b.name.slice(0, 200) : null, kind: "reference" });
      return videoOut(v);
    });

    // A whole Drive folder: a library folder of its own named after it (never mixed into another of the same name),
    // every video in it linked, its folders made the same way down (up to 200 videos and the library's depth). A video
    // already in the library is moved into its folder, not linked twice; one in the Trash comes back. Importing the
    // same Drive folder again adds only what is new; the folder stays linked to Drive, so videos put in the Drive
    // folder later come in by themselves (services/driveLibrary.ts).
    a.post("/videos/drive-folder", async (req) => importDriveFolder(req.user!.id, DriveFolderImportInput.parse(req.body)));

    // Built-in sample footage: processed on the server, original kept so exports work without asking.
    a.post("/videos/sample", async (req) => {
      const { kind, libraryFolderId } = SampleAddInput.parse(req.body ?? {});
      const inFolder = await intoFolder(req.user!.id, libraryFolderId);
      const v = await prisma.video.create({ data: { kind: kind || "footage", libraryFolderId: inFolder,
        userId: req.user!.id, name: "Sample footage", seconds: 41, sizeBytes: BigInt(989_324), originalSize: BigInt(989_324), originalName: "sample-footage.mp4",
        orientation: "Landscape", source: "local", sample: true, sourceKey: drive.SAMPLE_KEYS.talking, status: "previewing", progress: 0, art: randomArt(),
      } });
      await enqueue<ProxyJob>("proxy", { videoId: v.id });
      return [await videoOut(v)];
    });

    // ------- the original kept on the user's computer (added in the Rendrr Mac or Windows app, never uploaded) -------
    a.post("/videos/:id/mac-original", async (req) => {
      const v = await prisma.video.findFirst({ where: { id: (req.params as { id: string }).id, userId: req.user!.id } });
      if (!v) throw notFound("video");
      if (v.source !== "local") return { kept: false };
      const b = (req.body ?? {}) as Record<string, unknown>;
      const name = deviceName(String(b.device ?? ""));
      const mo = macOriginalOf({ macOriginal: { ...b, device: name, deviceId: deviceIdOf(b.deviceId, name), at: Date.now() } });
      if (!mo) throw new AppError("That does not describe a video file.", 400, "bad-request");
      await prisma.video.update({ where: { id: v.id }, data: { macOriginal: mo } });
      return { kept: true };
    });

    // ---------------- local files: the browser makes the preview, we only receive it ----------------
    a.post("/videos/local", async (req) => {
      const { files, kind, libraryFolderId } = LocalFilesInput.parse(req.body);
      const userId = req.user!.id;
      const inFolder = await intoFolder(userId, libraryFolderId);
      // A folder picked whole: the same folders in the Library (inside the open one), each file in its own. Always new
      // folders: one of the same name already there is left alone (the new one is "B-roll (2)"), so two clients'
      // folders never mix. A level deeper than folders go lands in the deepest one allowed.
      const room = LIBRARY_FOLDER_MAX_DEPTH - (inFolder ? (await folderTree(userId)).depth(await ownLibraryFolder(userId, inFolder)) : 0);
      const made_folders = new Map<string, string>();
      const folderFor = async (path?: string): Promise<string | null> => {
        const parts = (path || "").split("/").map((x) => x.trim()).filter(Boolean).slice(0, Math.max(0, room));
        let parent = inFolder;
        for (let i = 0; i < parts.length; i++) {
          const key = parts.slice(0, i + 1).join("/").toLowerCase();
          if (!made_folders.has(key)) made_folders.set(key, (await newFolder(userId, parts[i], parent)).id);
          parent = made_folders.get(key)!;
        }
        return parent;
      };
      const where: (string | null)[] = [];
      for (const f of files) where.push(await folderFor(f.folder));
      const made = await Promise.all(files.map((f, i) => prisma.video.create({ data: { kind: kind || "footage", libraryFolderId: where[i],
        userId: req.user!.id, name: stripExt(f.name).slice(0, 200), sizeBytes: BigInt(f.size), originalSize: BigInt(f.size), originalName: f.name,
        source: "local", status: "previewing", progress: 0, art: randomArt(),
      } })));
      return Promise.all(made.map(videoOut));
    });

    a.post("/videos/:id/local/progress", async (req) => {
      const v = await ownedVideo(req.user!.id, (req.params as { id: string }).id);
      const b = LocalProgressInput.parse(req.body);
      if (!["previewing", "uploading", "paused", "failed"].includes(v.status)) return videoOut(v);
      const u = await prisma.video.update({ where: { id: v.id }, data: { status: b.status, progress: b.progress != null ? Math.round(b.progress) : v.progress, error: b.status === "failed" ? (b.error || "We could not read this file. Check it plays on your computer, then add it again.") : null } });
      return videoOut(u);
    });

    a.post("/videos/pause", async (req) => {
      const raw = (req.body as { ids?: unknown })?.ids;
      const ids = (Array.isArray(raw) ? raw : []).filter((x): x is string => typeof x === "string").slice(0, 50);
      await prisma.video.updateMany({ where: { id: { in: ids }, userId: req.user!.id, status: { in: ["previewing", "uploading"] }, sample: false }, data: { status: "paused" } });
      return { ok: true };
    });

    a.post("/videos/:id/resume", async (req) => {
      const v = await ownedVideo(req.user!.id, (req.params as { id: string }).id);
      if (v.status !== "paused") return videoOut(v);
      return videoOut(await prisma.video.update({ where: { id: v.id }, data: { status: "previewing" } }));
    });

    a.post("/videos/:id/local/upload-urls", async (req) => {
      const v = await ownedVideo(req.user!.id, (req.params as { id: string }).id);
      if (v.source !== "local") throw new AppError("That footage lives in Google Drive.", 400);
      const base = `${req.user!.id}/${v.id}`;
      const proxyKey = `${PREFIX.proxies}${base}.mp4`, audioKey = `${PREFIX.audio}${base}.m4a`;
      await prisma.video.update({ where: { id: v.id }, data: { status: "uploading", progress: 0 } });
      return { proxy: { url: await signPut(proxyKey, "video/mp4", 3 * 3600), contentType: "video/mp4" }, audio: { url: await signPut(audioKey, "audio/mp4", 3 * 3600), contentType: "audio/mp4" } };
    });

    a.post("/videos/:id/local/complete", async (req) => {
      const v = await ownedVideo(req.user!.id, (req.params as { id: string }).id);
      const b = LocalCompleteInput.parse(req.body);
      const base = `${req.user!.id}/${v.id}`;
      const proxyKey = `${PREFIX.proxies}${base}.mp4`, audioKey = `${PREFIX.audio}${base}.m4a`;
      const [ph, ah] = await Promise.all([headObject(proxyKey), headObject(audioKey)]);
      if (!ph || !ah) throw new AppError("The preview did not finish uploading. Try again.", 400, "upload");
      await assertMayAddFootage(req.user!.id, b.seconds / 60, v.id);
      const u = await prisma.video.update({ where: { id: v.id }, data: {
        proxyKey, audioKey, seconds: b.seconds, width: b.width, height: b.height, fps: b.fps ?? 30, orientation: orientationOf(b.width, b.height),
        previewSizeBytes: BigInt(ph.size + ah.size), status: "processing", step: 0, progress: null, error: null,
        previewExpiresAt: new Date(Date.now() + PREVIEW_RETENTION_DAYS * DAY_MS), // a fresh copy gets the full 30 days
        // Made on the user's computer (the usage page shows where each footage step ran; the worker adds the transcript).
        madeOn: { ...(v.madeOn && typeof v.madeOn === "object" && !Array.isArray(v.madeOn) ? (v.madeOn as object) : {}),
          preview: { on: "computer", by: b.by ?? "browser", ...(b.device ? { device: deviceName(b.device) } : {}), at: Date.now() } },
      } });
      await enqueue<AnalyzeJob>("analyze", { videoId: v.id });
      return videoOut(u);
    });

    a.post("/videos/:id/reconnect", async (req) => {
      const v = await ownedVideo(req.user!.id, (req.params as { id: string }).id);
      const { fileId } = ReconnectInput.parse(req.body);
      const conn = await driveConn(req.user!.id);
      const f = await drive.getFile(req.user!.id, fileId, conn.stub);
      if (!f) throw new AppError("Pick the file in Drive to reconnect it.", 400, "drive");
      const u = await prisma.video.update({ where: { id: v.id }, data: { driveFileId: f.id, status: "linking", error: null, step: null, sourceKey: conn.stub ? (f as { sampleKey?: string }).sampleKey ?? v.sourceKey : null } });
      await enqueue<ProxyJob>("proxy", { videoId: v.id });
      return videoOut(u);
    });

    a.post("/videos/:id/rebuild", async (req) => {
      const v = await ownedVideo(req.user!.id, (req.params as { id: string }).id);
      if (v.source === "drive" || v.sample || (v.source === "upload" && v.sourceKey)) {
        // Once: a second press while the preview is being made again joins it.
        const won = await prisma.video.updateMany({ where: { id: v.id, status: { notIn: BUSY_STATUSES } }, data: { status: v.sample ? "previewing" : "preview", progress: 0, error: null } });
        if (won.count) await enqueue<ProxyJob>("proxy", { videoId: v.id });
        return videoOut(await prisma.video.findUniqueOrThrow({ where: { id: v.id } }));
      }
      return videoOut(await prisma.video.update({ where: { id: v.id }, data: { status: "previewing", progress: 0, error: null } }));
    });

    // ---------------- Google Drive ----------------
    a.get("/drive/status", async (req) => {
      const c = await prisma.driveConnection.findUnique({ where: { userId: req.user!.id } });
      const real = c && !c.stub ? c : null;
      // saveAnywhere: Google lets Rendrr add files to the user's own folders (finals saved where they say), not only to
      // folders Rendrr made.
      return { connected: !!real, email: real?.googleEmail || null, stub: false, available: features().drive, saveAnywhere: !!real && drive.canSaveAnywhere(real.scopes), photos: !!real && drive.canPickPhotos(real.scopes) };
    });
    a.post("/drive/connect", async (req) => {
      const userId = req.user!.id;
      if (features().drive) {
        const origin = webOrigin(req);
        if (!origin) throw new AppError("Open Rendrr from its own address to connect Google Drive.", 400, "drive");
        // write: also ask to add files to the user's own folders (saving finals where they say in their Drive);
        // photos: also ask to choose from Google Photos. What was allowed before is kept (include_granted_scopes).
        const b = (req.body || {}) as { write?: unknown; photos?: unknown };
        const had = await prisma.driveConnection.findUnique({ where: { userId } });
        const keep = had && !had.stub ? had.scopes : "";
        return { connected: false, authUrl: drive.authUrl(signState(userId, origin), { write: b.write === true || drive.canSaveAnywhere(keep), photos: b.photos === true || drive.canPickPhotos(keep) }) };
      }
      // TODO(key): GOOGLE_CLIENT_ID/SECRET unset. No fake Drive: the user is told Drive is not set up yet.
      throw new AppError(DRIVE_OFF, 409, "drive-off");
    });
    // Second half of the Google consent: only the Rendrr account that started it can finish it.
    a.post("/drive/complete", async (req) => {
      const { code, state } = (req.body || {}) as { code?: unknown; state?: unknown };
      const st = typeof state === "string" ? readState(state) : null;
      if (typeof code !== "string" || !code || !st) throw new AppError("Google Drive was not connected. Try again.", 400, "drive");
      if (st.userId !== req.user!.id) throw new AppError("This Google Drive link was started from a different Rendrr account. Connect again from your own Rendrr.", 403, "drive");
      const userId = req.user!.id;
      const t = await drive.exchangeCode(code).catch(() => null);
      if (!t) throw new AppError("Google Drive was not connected. Try again.", 400, "drive");
      if (!t.refreshToken) throw new AppError("Google did not give Rendrr lasting access. Remove Rendrr from your Google account's connected apps, then connect again.", 400, "drive");
      const c = await prisma.driveConnection.upsert({ where: { userId }, create: { userId, googleEmail: t.email, refreshToken: encrypt(t.refreshToken), scopes: t.scope, stub: false }, update: { googleEmail: t.email, refreshToken: encrypt(t.refreshToken), scopes: t.scope, stub: false, connectedAt: new Date() } });
      return { connected: true, email: c.googleEmail, stub: false, photos: drive.canPickPhotos(c.scopes), saveAnywhere: drive.canSaveAnywhere(c.scopes) };
    });
    a.post("/drive/disconnect", async (req) => {
      await prisma.driveConnection.deleteMany({ where: { userId: req.user!.id } });
      return { connected: false, email: null };
    });
    a.get("/drive/files", async (req) => {
      const qs = req.query as { folderId?: string; driveId?: string; view?: string; q?: string; drives?: string };
      const view = (["folder", "shared", "recent", "search"] as const).find((v) => v === qs.view) || "folder";
      const conn = await driveConn(req.user!.id);
      const [{ folders, files, truncated }, drives] = await Promise.all([
        drive.browse(req.user!.id, { view, folderId: String(qs.folderId || "root").slice(0, 200), driveId: qs.driveId ? String(qs.driveId).slice(0, 200) : undefined, q: String(qs.q || "").slice(0, 100) }, conn.stub),
        qs.drives ? drive.sharedDrives(req.user!.id, conn.stub).catch(() => []) : Promise.resolve(undefined),
      ]);
      // In the library already (one in the Trash is not: it can be picked again, and comes back).
      const linked = new Set((await prisma.video.findMany({ where: { userId: req.user!.id, source: "drive", status: { not: "missing" }, deletedAt: null }, select: { driveFileId: true } })).map((v) => v.driveFileId));
      return { folders, files: files.map((f) => ({ id: f.id, folderId: f.folderId, name: f.name, size: fmtSize(f.sizeBytes), seconds: f.seconds, date: f.date, added: linked.has(f.id) })), truncated, ...(drives ? { drives } : {}) };
    });
  });
}
