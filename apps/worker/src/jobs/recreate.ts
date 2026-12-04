// Recreate a reference end to end (Rendrr's port of reanimate): the frames side, in the frames queue. A filmstrip of a
// video or a render (labelled contact sheets to read frame by frame), and a render compared with a reference frame by
// frame (python/recreate.py). Each is saved at the key the API gives (key.json with its sheets' keys, key-N.jpg), so
// asking again reads it back and a slow one is picked up on the next call.
import { headObject, putObject, signGet, uploadFile, type CompareJob, type FilmstripJob } from "@rendrr/core";
import { prisma } from "@rendrr/db";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JobError, run } from "../lib/ffmpeg";
import type { Ctx } from "../lib/job";

const HERE = dirname(fileURLToPath(import.meta.url));
const PYTHON = process.env.PYTHON_BIN || "python3";
const SCRIPT = join(HERE, "../../python/recreate.py");
const MATCH = join(HERE, "../../python/frame_match.py");

type Saved = { file: string; key?: string; times: number[] };
async function save(ctx: Ctx, key: string, out: string, json: string): Promise<{ key: string }> {
  const data = JSON.parse(await readFile(join(out, json), "utf8")) as { sheets: Saved[] };
  for (const [n, s] of data.sheets.entries()) {
    s.key = `${key}-${n + 1}.jpg`;
    await uploadFile(s.key, join(out, s.file), "image/jpeg");
  }
  await putObject(`${key}.json`, JSON.stringify(data), "application/json");
  return { key: `${key}.json` };
}

/** A filmstrip of a video's preview copy (original seconds) or of a render (edit seconds). */
export async function filmstripJob(ctx: Ctx, f: FilmstripJob, src: { videoId?: string; renderId?: string }): Promise<{ key: string }> {
  if (await headObject(`${f.key}.json`)) return { key: `${f.key}.json` }; // made before
  let url: string, label = "footage";
  if (src.renderId) {
    const r = await prisma.render.findUnique({ where: { id: src.renderId }, select: { outputKey: true } });
    if (!r?.outputKey) throw new JobError("That render has no file.", "not-found", false);
    url = await signGet(r.outputKey, 1800); label = "edit";
  } else {
    const v = src.videoId ? await prisma.video.findUnique({ where: { id: src.videoId }, select: { proxyKey: true, name: true, status: true } }) : null;
    if (!v?.proxyKey) throw new JobError(v ? `"${v.name}" has no preview copy yet (it is ${v.status}).` : "That video is gone.", "not-ready", false);
    url = await signGet(v.proxyKey, 1800);
  }
  const out = join(ctx.dir, "filmstrip");
  await run(PYTHON, [SCRIPT, "filmstrip", "--video", url, "--from", String(f.from), "--to", String(f.to), "--fps", String(f.fps), "--cols", String(f.cols), "--rows", String(f.rows), "--tile", String(f.tile), "--label", label, "--out", out], { signal: ctx.signal });
  return save(ctx, f.key, out, "manifest.json");
}

/** A render compared with a reference video, frame by frame. */
export async function compareJob(ctx: Ctx, c: CompareJob, renderId: string): Promise<{ key: string }> {
  if (await headObject(`${c.key}.json`)) return { key: `${c.key}.json` };
  const r = await prisma.render.findUnique({ where: { id: renderId }, select: { outputKey: true, userId: true } });
  if (!r?.outputKey) throw new JobError("That render has no file.", "not-found", false);
  const v = await prisma.video.findUnique({ where: { id: c.refVideoId }, select: { proxyKey: true, userId: true, name: true, status: true } });
  if (!v || v.userId !== r.userId) throw new JobError("That reference video is gone.", "not-found", false);
  if (!v.proxyKey) throw new JobError(`"${v.name}" has no preview copy yet (it is ${v.status}).`, "not-ready", false);
  const [refUrl, renderUrl] = await Promise.all([signGet(v.proxyKey, 1800), signGet(r.outputKey, 1800)]);
  const out = join(ctx.dir, "compare");
  const started = Date.now();
  await run(PYTHON, [SCRIPT, "compare", "--ref", refUrl, "--clone", renderUrl, "--ref-from", String(c.refFrom), "--ref-to", String(c.refTo), "--fps", String(c.fps),
    ...(c.offset != null ? ["--offset", String(c.offset)] : []), ...(c.refCuts ? ["--ref-cuts", c.refCuts.join(",")] : []), "--out", out], { signal: ctx.signal });
  // The match score (HyperFrames' diff, python/frame_match.py): SSIM for the whole frame and each cell of a 4x4 grid,
  // frame-exact cuts, cells left empty, the sound's offset and the worst moments as pictures. Read at the alignment
  // the compare found, so both say the same frame.
  const rep = JSON.parse(await readFile(join(out, "report.json"), "utf8")) as { offsetS: number; refFrom: number; refTo: number; match?: unknown; warnings: string[] };
  const shift = rep.offsetS;
  const m = join(ctx.dir, "match");
  try {
    const drawn = join(ctx.dir, "drawn.json");
    if (c.drawn?.length) await writeFile(drawn, JSON.stringify(c.drawn));
    await run(PYTHON, [MATCH, "score", "--ref", refUrl, "--clone", renderUrl, "--ref-from", String(rep.refFrom + Math.max(0, -shift)), "--ref-to", String(rep.refTo),
      "--clone-from", String(Math.max(0, shift)), "--fps", String(c.fps), ...(c.drawn?.length ? ["--drawn", drawn] : []), "--out", m], { signal: ctx.signal });
    const match = JSON.parse(await readFile(join(m, "match.json"), "utf8")) as { worst: { file?: string; key?: string }[] };
    for (const [n, w] of match.worst.entries()) {
      if (!w.file) continue;
      w.key = `${c.key}-worst-${n + 1}.jpg`;
      await uploadFile(w.key, join(m, w.file), "image/jpeg");
    }
    rep.match = match;
  } catch (e) {
    if (ctx.signal.aborted) throw e;
    rep.warnings.push(`the match score could not be made (${(e as Error).message.slice(0, 160)}), so only the pixel difference below was measured`);
  }
  await writeFile(join(out, "report.json"), JSON.stringify(rep));
  const saved = await save(ctx, c.key, out, "report.json");
  console.log(`[recreate] ${renderId} against ${c.refVideoId} ${c.refFrom}-${c.refTo}s compared in ${Math.round((Date.now() - started) / 1000)}s`);
  return saved;
}
