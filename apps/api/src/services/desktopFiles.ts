// Files on the user's computer that the AI asks Rendrr to bring in (add_audio / add_footage fromComputer). The AI has
// the file there (it saved it to Downloads, say) but its own network cannot reach Rendrr's upload link (Claude's code
// workspace and Claude on the computer reach only the hosts on the user's allowlist). The Rendrr app on that computer
// is signed in and has its own network: Rendrr gives it a task (the path and a one-time upload link); the web page in
// the app claims it and hands it to the app, which asks the user and sends the file (desktop/files.js). The tool waits
// a little for it and answers with the file's id, as an upload from the AI would.
import { AppError, macDevices, redis } from "@rendrr/core";
import { prisma } from "@rendrr/db";
import { randomBytes } from "node:crypto";
import { footageUploadLink, type FootageOpts } from "./footage";

/** A task: the file asked for, the link it goes to, and how it ended. */
export type FileTask = {
  id: string; userId: string; deviceId: string; device: string | null; path: string; uploadUrl: string;
  ai: string; project: string | null; at: number;
  state: "waiting" | "sending" | "done" | "failed"; result?: Record<string, unknown> | null; error?: string | null;
};
const KEEP_S = 1800; // the upload link lasts 30 minutes too
const k = { task: (id: string) => `dfile:${id}`, list: (userId: string) => `dfiles:${userId}` };
const parse = (s: string | null): FileTask | null => { if (!s) return null; try { return JSON.parse(s) as FileTask; } catch { return null; } };
const save = async (t: FileTask) => { await redis().set(k.task(t.id), JSON.stringify(t), "EX", KEEP_S); };

/** The user's computer with a Rendrr app that can send files, the one seen last (null: none open). */
export async function fileDevice(userId: string) {
  const all = await macDevices(userId).catch(() => []);
  return all.find((d) => d.files) ?? null;
}

/** Queues the file for the app on the user's computer: the task, or null when no app there can send files. */
export async function queueFileTask(userId: string, path: string, o: FootageOpts & { aiName?: string }): Promise<FileTask | null> {
  const dev = await fileDevice(userId);
  if (!dev) return null;
  const link = await footageUploadLink(userId, o);
  const project = o.projectId ? (await prisma.project.findUnique({ where: { id: o.projectId }, select: { name: true } }))?.name ?? null : null;
  const t: FileTask = { id: randomBytes(12).toString("base64url"), userId, deviceId: dev.id, device: dev.name, path: path.trim().slice(0, 1000), uploadUrl: link.url,
    ai: o.aiName || (o.ai === "chatgpt" ? "ChatGPT" : "Claude"), project, at: Date.now(), state: "waiting" };
  await save(t);
  await redis().hset(k.list(userId), t.id, t.deviceId);
  await redis().expire(k.list(userId), KEEP_S);
  return t;
}

/** One of the user's tasks (others' are not found). */
export async function fileTask(userId: string, id: string): Promise<FileTask> {
  const t = parse(await redis().get(k.task(String(id).slice(0, 40))));
  if (!t || t.userId !== userId) throw new AppError("That file request is gone (they last 30 minutes). Ask again with fromComputer.", 404, "not-found");
  return t;
}

/** Waits up to ms for the task to end (done or failed); its latest state either way. */
export async function waitFileTask(userId: string, id: string, ms: number): Promise<FileTask> {
  const end = Date.now() + ms;
  for (;;) {
    const t = await fileTask(userId, id);
    if (t.state === "done" || t.state === "failed" || Date.now() >= end) return t;
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** The tasks waiting for this computer (the app's page asks every few seconds). */
export async function waitingFileTasks(userId: string, deviceId: string) {
  const ids = await redis().hgetall(k.list(userId)).catch(() => ({} as Record<string, string>));
  const out: { id: string; path: string; ai: string; project: string | null }[] = [];
  for (const [id, dev] of Object.entries(ids)) {
    // Meant for this computer (a computer known only by its name may spell it differently: any such one may take it).
    if (deviceId && dev !== deviceId && !dev.startsWith("name:") && !deviceId.startsWith("name:")) continue;
    const t = parse(await redis().get(k.task(id)));
    if (!t) { await redis().hdel(k.list(userId), id); continue; }
    if (t.state === "waiting") out.push({ id: t.id, path: t.path, ai: t.ai, project: t.project });
  }
  return out;
}

/** The app takes a task (only once): its path, link and the words for the question it asks. */
export async function claimFileTask(userId: string, id: string) {
  const t = await fileTask(userId, id);
  if (t.state !== "waiting") return { task: null };
  // One window takes it: the first to set the claim key.
  const won = await redis().set(`${k.task(id)}:claim`, "1", "EX", KEEP_S, "NX");
  if (won !== "OK") return { task: null };
  t.state = "sending"; await save(t);
  await redis().hdel(k.list(userId), id);
  return { task: { id: t.id, path: t.path, uploadUrl: t.uploadUrl, ai: t.ai, project: t.project } };
}

/** How the app's send ended: the upload link's answer, or why not. */
export async function endFileTask(userId: string, id: string, r: { result?: unknown; error?: unknown }) {
  const t = await fileTask(userId, id);
  if (t.state === "done" || t.state === "failed") return { ok: true };
  const res = r.result && typeof r.result === "object" ? (r.result as Record<string, unknown>) : null;
  const ok = !!res && ["soundId", "videoId", "graphicId"].some((x) => typeof res[x] === "string");
  t.state = ok ? "done" : "failed";
  t.result = ok ? Object.fromEntries(["soundId", "videoId", "graphicId", "name", "status", "seconds", "still", "text"].filter((x) => x in res!).map((x) => [x, res![x]])) : null;
  t.error = ok ? null : String(r.error || "The Rendrr app could not send the file.").slice(0, 300);
  await save(t);
  return { ok: true };
}

const CARD = "open the edit with open_projects and ask the user to drop the file on the + at the left of the Rendrr card's comment box (no settings needed)";
/** What the AI is told about a task: the file's id and how to use it, still sending, or why not and what instead. */
export function fileTaskText(t: FileTask, tool: "add_audio" | "add_footage"): { text: string; data: Record<string, unknown> } {
  const on = t.device ? `the Rendrr app on "${t.device}"` : "the Rendrr app on the user's computer";
  if (t.state === "done" && t.result) return { text: `Sent by ${on}: ${String(t.result.text || "")}`.trim(), data: { ...t.result, fileTaskId: t.id } };
  if (t.state === "failed") return { text: `${on[0].toUpperCase() + on.slice(1)} could not send ${t.path}: ${t.error}${t.error === "The user said no." ? "" : ` Fix the path (the file must be in Downloads, Desktop, Movies or Music), or ${CARD}.`} Never ask the user to change their AI's settings.`, data: { fileTaskId: t.id, state: t.state, error: t.error } };
  const what = t.state === "waiting" ? `waiting for ${on} to take it` : `${on} is asking the user and sending it`;
  return { text: `${t.path}: ${what}. The user may need to click Allow in the Rendrr app. ${tool} {fileTaskId: "${t.id}", wait_seconds: 60} waits for it and gives its id.`, data: { fileTaskId: t.id, state: t.state } };
}

/** The answer when no Rendrr app that can send files is open. */
export const noFileDeviceText = `The Rendrr app (Mac or Windows) is not open on the user's computer, or is too old to send files, so fromComputer cannot be used now. Instead ${CARD}; or use url (a share link) or driveFileId. Never ask the user to change their AI's settings.`;
