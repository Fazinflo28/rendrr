// A video's picture (the Library, the @ footage picker, project cards): one small JPEG per video under posters/, kept as
// long as the video. The 30-day preview clean-up never takes it, so an expired preview still shows what the clip is.
import { prisma, type Video } from "@rendrr/db";
import { PREFIX } from "@rendrr/shared";
import { drivePicture } from "./drive";
import { copyObject, putObject } from "./storage";

export const posterKey = (v: { userId: string; id: string }) => `${PREFIX.posters}${v.userId}/${v.id}.jpg`;
export const isPoster = (key: string | null | undefined) => !!key && key.startsWith(PREFIX.posters);

/** Keeps a copy of a picture the video already has (a preview frame) as its lasting poster; returns the poster key. */
export async function keepAsPoster(v: { userId: string; id: string }, frameKey: string): Promise<string> {
  const key = posterKey(v);
  if (frameKey !== key) await copyObject(frameKey, key);
  return key;
}

/** For a Drive video with no picture: Drive's own picture, saved as its poster (no download of the video). Returns the
 *  key, or null when Drive has none or cannot be reached (the picture comes with the preview then). */
export async function posterFromDrive(v: Pick<Video, "userId" | "id" | "driveFileId" | "thumbKey">): Promise<string | null> {
  if (v.thumbKey || !v.driveFileId) return v.thumbKey ?? null;
  const bytes = await drivePicture(v.userId, v.driveFileId).catch(() => null);
  if (!bytes) return null;
  const key = posterKey(v);
  await putObject(key, bytes, "image/jpeg", bytes.length);
  await prisma.video.updateMany({ where: { id: v.id, thumbKey: null }, data: { thumbKey: key } });
  return key;
}
