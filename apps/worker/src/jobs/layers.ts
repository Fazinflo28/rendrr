// create_graphic layersFrom, the frames side: a video's frame split into its elements (python/elements.py: texts, images,
// icons, buttons, cards, the background) with each image, icon and text cut out as its own picture and the background
// painted clean, and how each element came on since the scene began. Saved at the key the API gives (key.json with
// the elements and each layer's key, key/<id>.webp, key/plate.webp), so asking again reads it back.
import { headObject, putObject, signGet, uploadFile, type LayersJob } from "@rendrr/core";
import { prisma } from "@rendrr/db";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JobError, run } from "../lib/ffmpeg";
import type { Ctx } from "../lib/job";

const HERE = dirname(fileURLToPath(import.meta.url));
const PYTHON = process.env.PYTHON_BIN || "python3";

type Layers = { size: [number, number]; plate: string; files: Record<string, { file: string; box: number[]; key?: string }>; plateKey?: string };
type Found = { elements: unknown[]; layers?: Layers };

export async function layersJob(ctx: Ctx, l: LayersJob, videoId?: string): Promise<{ key: string }> {
  if (await headObject(`${l.key}.json`)) return { key: `${l.key}.json` }; // made before
  const v = videoId ? await prisma.video.findUnique({ where: { id: videoId }, select: { proxyKey: true, name: true, status: true, seconds: true } }) : null;
  if (!v?.proxyKey) throw new JobError(v ? `"${v.name}" has no preview copy yet (it is ${v.status}).` : "That video is gone.", "not-ready", false);
  const url = await signGet(v.proxyKey, 1800);
  const at = Math.min(Math.max(0, l.at), Math.max(0, v.seconds - 0.05));
  const dir = join(ctx.dir, "layers"), out = join(ctx.dir, "layers.json");
  await run(PYTHON, [join(HERE, "../../python/elements.py"), "--video", url, "--at", at.toFixed(3),
    ...(l.from != null && l.from < at ? ["--start", Math.max(0, l.from).toFixed(3)] : []), "--dir", dir, "--out", out],
    { signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(180_000)]), stallMs: 90_000 });
  const found = JSON.parse(await readFile(out, "utf8")) as Found;
  const L = found.layers;
  if (!L) throw new JobError("The frame could not be split into layers.", "layers", false);
  for (const f of Object.values(L.files)) {
    f.key = `${l.key}/${f.file}`;
    await uploadFile(f.key, join(dir, f.file), "image/webp");
  }
  L.plateKey = `${l.key}/${L.plate}`;
  await uploadFile(L.plateKey, join(dir, L.plate), "image/webp");
  await putObject(`${l.key}.json`, JSON.stringify({ ...found, at }), "application/json");
  return { key: `${l.key}.json` };
}
