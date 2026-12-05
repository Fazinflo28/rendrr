// Style files from the user's own edits (save_style fromProjectId; apply_edits apply_style styleId; Assets > Style files): the edit read into a
// recipe and a skill file (packages/shared/src/editStyle.ts), kept per user.
import { prisma, Prisma, type EditStyle } from "@rendrr/db";
import { editRecipe, editStyleChecklist, editStyleCode, editStyleOps, editStyleSummary, TimelineSchema, type EditRecipe, type Timeline } from "@rendrr/shared";
import { notFound } from "@rendrr/core";
import { getOwnedProject } from "./projects";

/** Reads the edit's current version and saves it as a style file. */
export async function saveEditStyle(userId: string, projectId: string, name: string, notes?: string[]): Promise<EditStyle> {
  const p = await getOwnedProject(userId, projectId);
  const parsed = TimelineSchema.safeParse(p.timeline);
  const tl = (parsed.success ? parsed.data : p.timeline) as unknown as Timeline;
  const ids = [...new Set(tl.tracks.v3.map((c) => c.graphicId).filter((x): x is string => !!x))];
  const gs = ids.length ? await prisma.graphic.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const recipe = editRecipe(tl, { project: p.name, aspect: p.aspect, graphicNames: Object.fromEntries(gs.map((g) => [g.id, g.name])), notes });
  const s = await prisma.editStyle.create({ data: { userId, name, summary: editStyleSummary(recipe), sourceProjectId: p.id, sourceVersion: p.currentVersion, code: "", recipe: recipe as unknown as Prisma.InputJsonValue } });
  // The code names its own id, so the AI reading it knows what to apply.
  return prisma.editStyle.update({ where: { id: s.id }, data: { code: editStyleCode(name, recipe, s.id) } });
}

export async function ownedEditStyle(userId: string, id: string): Promise<EditStyle> {
  const s = await prisma.editStyle.findFirst({ where: { id, userId, deletedAt: null } });
  if (!s) throw notFound("That style file does not exist. list_styles lists the user's style files.");
  return s;
}

export async function findEditStyle(userId: string, id: string): Promise<EditStyle | null> {
  return prisma.editStyle.findFirst({ where: { id, userId, deletedAt: null } });
}

export function editStyleParts(s: EditStyle) {
  const recipe = s.recipe as unknown as EditRecipe;
  return { recipe, ops: editStyleOps(recipe), checklist: editStyleChecklist(recipe) };
}

export async function editStyleLines(userId: string): Promise<string[]> {
  const ss = await prisma.editStyle.findMany({ where: { userId, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 100 });
  return ss.map((s) => `${s.id} | ${s.name} | ${s.summary}`);
}

/** The web's view: everything but the user id. */
export function editStyleView(s: EditStyle) {
  return { id: s.id, name: s.name, summary: s.summary, code: s.code, sourceProjectId: s.sourceProjectId, sourceVersion: s.sourceVersion, favorite: s.favorite, createdAt: s.createdAt, updatedAt: s.updatedAt };
}
