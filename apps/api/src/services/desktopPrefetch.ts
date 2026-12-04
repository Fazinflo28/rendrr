// An edit opened in the Rendrr app on the user's computer: the files its renders there will read, so the app fetches
// them into its cache ahead and the next render starts at once. Named exactly as a render's task names them (the
// cache key: storage key and ETag; a Drive original: its file, size and when it last changed), so the render finds them.
import { drive, driveKeep, headObject, signGet } from "@rendrr/core";
import { prisma } from "@rendrr/db";
import { libraryVideoIds, sourceVideoIds, type Timeline } from "@rendrr/shared";

export type PrefetchItem = { url: string; size: number; cache?: string; keep?: string; headers?: { authorization: string } };

const LINK_S = 6 * 3600;

export async function desktopPrefetch(userId: string, projectId: string): Promise<PrefetchItem[]> {
  const project = await prisma.project.findFirst({ where: { id: projectId, userId, deletedAt: null }, select: { videoId: true, timeline: true } });
  if (!project) return [];
  const tl = project.timeline as unknown as Timeline;
  const safe = <T,>(f: () => T[]): T[] => { try { return f(); } catch { return []; } };
  // The edit's own footage (its final reads the originals) first, then the library videos it plays.
  const main = Array.from(new Set([project.videoId, ...safe(() => sourceVideoIds(tl))]));
  const library = safe(() => libraryVideoIds(tl)).filter((id) => !main.includes(id));
  const videos = await prisma.video.findMany({ where: { id: { in: [...main, ...library].slice(0, 40) }, userId }, select: { id: true, proxyKey: true, sourceKey: true, source: true, driveFileId: true } });
  const byId = new Map(videos.map((v) => [v.id, v]));
  const fromStorage = async (key: string | null): Promise<PrefetchItem | null> => {
    if (!key) return null;
    const h = await headObject(key).catch(() => null);
    return h && h.size > 0 ? { url: await signGet(key, LINK_S), size: h.size, cache: `${key}#${h.etag || h.size}` } : null;
  };
  const conn = main.some((id) => byId.get(id)?.source === "drive") ? await prisma.driveConnection.findUnique({ where: { userId } }) : null;
  const out: (PrefetchItem | null)[] = [];
  // Preview copies first (small, and every preview reads them), then the originals a final reads.
  for (const id of [...main, ...library]) { const v = byId.get(id); if (v) out.push(await fromStorage(v.proxyKey)); }
  for (const id of main) {
    const v = byId.get(id);
    if (!v) continue;
    if (v.sourceKey) out.push(await fromStorage(v.sourceKey));
    else if (v.source === "drive" && v.driveFileId && conn && !conn.stub) {
      const f = await drive.getFile(userId, v.driveFileId, false).catch(() => null);
      const size = Number(f?.sizeBytes || 0);
      if (!f || !(size > 0)) continue;
      const m = await drive.mediaRequest(userId, v.driveFileId).catch(() => null);
      if (m) out.push({ url: m.url, size, headers: { authorization: m.headers.authorization }, keep: driveKeep({ fileId: v.driveFileId, ...(f.date ? { version: String(f.date) } : {}) }, size) });
    }
  }
  return out.filter((x): x is PrefetchItem => !!x);
}
