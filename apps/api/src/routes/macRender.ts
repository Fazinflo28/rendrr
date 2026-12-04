// Rendering on the user's Mac (core/macRender.ts). The Rendrr web app, open in the Mac app, lists the user's renders
// waiting for a Mac and takes one (signed in as the user); the Mac app's own process then downloads, renders and
// uploads, reporting here with the task's token (handed only to the Mac that took it). Done or failed, the worker
// waiting on the task carries on: it checks the file, or makes the render on Rendrr's cloud server instead.
import { claimMacTask, endMacMultipart, env, startMacMultipart, failMacTask, finishMacTask, listMacTasks, macInputLink, macManifest, macTaskRender, reportMacTask, type MacReport } from "@rendrr/core";
import { prisma } from "@rendrr/db";
import { stopRender } from "../services/render";
import { deviceName } from "@rendrr/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { authenticate } from "../auth";
import { deviceIdOf } from "../services/macExport";
import { claimFileTask, endFileTask, waitingFileTasks } from "../services/desktopFiles";
import { desktopPrefetch } from "../services/desktopPrefetch";

const ID = /^[0-9a-f-]{36}$/;
const tokenOf = (req: FastifyRequest) => String(req.headers["x-rendrr-task-token"] || "");
const gone = (reply: FastifyReply) => reply.code(404).send({ error: { message: "That render is not yours to report on, or it is over.", code: "not-found" } });
const fileIdOf = (req: FastifyRequest) => { const id = String((req.params as { id?: string }).id || ""); return /^[\w-]{8,40}$/.test(id) ? id : "-"; };
const idOf = (req: FastifyRequest) => { const id = String((req.params as { id?: string }).id || ""); return ID.test(id) ? id : null; };

export default async function macRender(app: FastifyInstance) {
  // ---- The Mac app's process, with the task's token ----
  app.post("/desktop/tasks/:id/progress", { config: { rateLimit: { max: 300, timeWindow: "1 minute" } } }, async (req, reply) => {
    const id = idOf(req);
    const b = (req.body ?? {}) as MacReport;
    const r = id ? await reportMacTask(id, tokenOf(req), { phase: b.phase, frac: Number(b.frac), cmd: Number(b.cmd), seconds: Number(b.seconds), sum: b.sum == null ? null : Number(b.sum) }) : null;
    return r ?? gone(reply);
  });
  app.post("/desktop/tasks/:id/done", async (req, reply) => {
    const id = idOf(req);
    const b = (req.body ?? {}) as { outputs?: Record<string, number>; saved?: string | null };
    const ok = id ? await finishMacTask(id, tokenOf(req), b.outputs && typeof b.outputs === "object" ? b.outputs : {}, typeof b.saved === "string" ? b.saved : null) : false;
    return ok ? { ok: true } : gone(reply);
  });
  // A big output uploaded in parts at the same time: started (a link per part), then put together or given up.
  app.post("/desktop/tasks/:id/parts", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req, reply) => {
    const id = idOf(req);
    const b = (req.body ?? {}) as { name?: unknown; size?: unknown };
    const r = id ? await startMacMultipart(id, tokenOf(req), String(b.name ?? "").slice(0, 300), Number(b.size)).catch(() => null) : null;
    return r ?? gone(reply);
  });
  app.post("/desktop/tasks/:id/parts/done", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req, reply) => {
    const id = idOf(req);
    const b = (req.body ?? {}) as { name?: unknown; uploadId?: unknown; etags?: unknown };
    const etags = Array.isArray(b.etags) ? b.etags.map(String) : null;
    const ok = id ? await endMacMultipart(id, tokenOf(req), String(b.name ?? "").slice(0, 300), String(b.uploadId ?? ""), etags).catch(() => false) : false;
    return ok ? { ok: true } : gone(reply);
  });
  // A fresh link for one of its files, when the one it has is refused mid-way (a Google Drive sign-in lasts an hour).
  app.post("/desktop/tasks/:id/link", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req, reply) => {
    const id = idOf(req);
    const name = String(((req.body ?? {}) as { name?: unknown }).name ?? "").slice(0, 300);
    const link = id && name ? await macInputLink(id, tokenOf(req), name).catch(() => null) : null;
    return link ?? gone(reply);
  });
  // The user chose Stop Export in the app's menu: the render ends for good (not handed to the cloud), as the web app's
  // Stop export does.
  app.post("/desktop/tasks/:id/stop", async (req, reply) => {
    const id = idOf(req);
    const t = id ? await macTaskRender(id, tokenOf(req)) : null;
    const r = t ? await prisma.render.findUnique({ where: { id: t.renderId } }) : null;
    if (!r || r.userId !== t!.userId) return gone(reply);
    return stopRender(r);
  });
  app.post("/desktop/tasks/:id/failed", async (req, reply) => {
    const id = idOf(req);
    const b = (req.body ?? {}) as { error?: string };
    const ok = id ? await failMacTask(id, tokenOf(req), String(b.error || "")) : false;
    return ok ? { ok: true } : gone(reply);
  });

  // ---- The web app in the Mac app, signed in ----
  await app.register(async (a) => {
    a.addHook("preHandler", authenticate);
    // ?device=: this computer's id (from its app): a render meant for another of the user's computers is left for it.
    // Files on this computer the user's AI asked for (add_audio / add_footage fromComputer): the app sends them.
    a.get("/desktop/files", async (req) => ({ tasks: await waitingFileTasks(req.user!.id, String((req.query as { device?: unknown }).device ?? "").slice(0, 100)) }));
    a.post("/desktop/files/:id/claim", async (req) => claimFileTask(req.user!.id, fileIdOf(req)));
    a.post("/desktop/files/:id/done", async (req) => endFileTask(req.user!.id, fileIdOf(req), { result: (req.body as { result?: unknown } | null)?.result }));
    a.post("/desktop/files/:id/failed", async (req) => endFileTask(req.user!.id, fileIdOf(req), { error: (req.body as { error?: unknown } | null)?.error }));
    // An edit opened in the app: the files its renders there read, for the app to fetch ahead.
    a.get("/desktop/prefetch/:projectId", async (req) => {
      const pid = String((req.params as { projectId?: string }).projectId || "");
      return { items: /^[\w-]{8,40}$/.test(pid) ? await desktopPrefetch(req.user!.id, pid).catch(() => []) : [] };
    });
    a.get("/desktop/tasks", async (req) => ({ tasks: await listMacTasks(req.user!.id, String((req.query as { device?: unknown }).device ?? "") || null) }));
    a.post("/desktop/tasks/:id/claim", async (req) => {
      const id = idOf(req);
      const b = (req.body as { device?: unknown; platform?: unknown; deviceId?: unknown } | null) ?? {};
      const name = deviceName(String(b.device ?? ""));
      const got = id ? await claimMacTask(req.user!.id, id, name, String(b.platform ?? ""), b.deviceId != null ? deviceIdOf(b.deviceId, name) : null) : null;
      return { task: got ? await macManifest(got.task, got.token, env().PUBLIC_API_URL) : null };
    });
  });
}
