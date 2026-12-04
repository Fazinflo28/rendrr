import { notFound, unauthorized } from "@rendrr/core";
import { prisma } from "@rendrr/db";
import { PLATFORMS, STYLE_TYPES } from "@rendrr/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { authenticate } from "../auth";
import { galleryOut, styleOut } from "../serialize";
import { templatesOut } from "../services/marketplace";
import { stylesById } from "../services/projects";
import { attachWaiting, galleryMedia } from "../services/galleryMedia";
import { galleryBreakdown, makeGalleryBreakdown } from "../services/styleFiles";
import { creatorRefDetail, listCreatorRefs, recreateFromCreatorRef } from "../services/creatorRefs";

/** Explore, Create and Styles are open to everyone. A valid login adds the user's own styles and likes. */
async function optionalAuth(req: FastifyRequest, reply: FastifyReply) {
  if (!req.headers.authorization && !req.headers["x-internal-secret"]) return;
  try { await authenticate(req, reply); } catch { req.user = undefined; }
}

export default async function explore(app: FastifyInstance) {
  app.addHook("preHandler", optionalAuth);
  const visible = (userId?: string) => (userId ? { OR: [{ ownerId: null }, { ownerId: userId }] } : { ownerId: null });

  app.get("/styles", async (req) => {
    const ss = await prisma.style.findMany({ where: visible(req.user?.id), orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
    return ss.map(styleOut);
  });
  // By creator: creators' videos, measured once. Recreate copies one into the user's library as their reference and
  // opens a new edit waiting for their footage. The id is the code users copy for their AI.
  app.get("/creator-refs", async () => listCreatorRefs());
  app.get("/creator-refs/:id", async (req) => creatorRefDetail((req.params as { id: string }).id));
  app.post("/creator-refs/:id/recreate", async (req) => {
    if (!req.user) throw unauthorized("Please log in to continue.");
    const b = (req.body ?? {}) as { folderId?: unknown };
    const r = await recreateFromCreatorRef(req.user.id, (req.params as { id: string }).id, { folderId: typeof b.folderId === "string" ? b.folderId : null });
    return { id: r.project.id, videoId: r.videoId };
  });
  app.get("/styles/filters", async () => ({ types: STYLE_TYPES, platforms: PLATFORMS }));
  app.get("/styles/:id", async (req) => {
    const s = await prisma.style.findFirst({ where: { id: (req.params as { id: string }).id, ...visible(req.user?.id) } });
    if (!s) throw notFound("That style does not exist.");
    return styleOut(s);
  });

  // A style the user (or their AI, with save_style) saved. Edits made with it keep their timeline as it is.
  app.delete("/styles/:id", async (req) => {
    if (!req.user) throw unauthorized("Please log in to continue.");
    const s = await prisma.style.findFirst({ where: { id: (req.params as { id: string }).id, ownerId: req.user.id } });
    if (!s) throw notFound("That style is not one of yours.");
    await prisma.style.delete({ where: { id: s.id } });
    return { ok: true };
  });

  app.get("/gallery", async (req) => {
    const me = req.user?.id || "";
    const items = await prisma.galleryItem.findMany({ orderBy: { createdAt: "desc" }, take: 300 });
    // Each video plays its real export (one still being made takes it now), with its price and whether it is in
    // this user's template library.
    return templatesOut(items, me);
  });
  // The style breakdown beside a published video: open to everyone (nothing private in it). Its publisher can make
  // it when there is none yet; publishing starts one on its own.
  app.get("/gallery/:id/breakdown", async (req) => galleryBreakdown((req.params as { id: string }).id, req.user?.id));
  app.post("/gallery/:id/breakdown", async (req) => {
    if (!req.user) throw unauthorized("Please log in to continue.");
    return makeGalleryBreakdown((req.params as { id: string }).id, req.user.id);
  });
}
