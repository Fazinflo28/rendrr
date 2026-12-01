// The template marketplace (packages/shared/src/marketplace.ts): published videos used as templates. A free one goes
// into the user's library in one tap. A paid one needs checkout, which stays off until a payment provider is
// connected: until then it answers "Premium templates open soon". Creators set any price on their own and see what
// their templates earn.
import { AppError, notFound } from "@rendrr/core";
import { prisma, type GalleryItem } from "@rendrr/db";
import { creatorCut, fmtPrice, MARKET_CREATOR_SHARE, MARKET_PAYOUT_MIN_CENTS, MARKET_RENDRR_SHARE } from "@rendrr/shared";
import { galleryOut } from "../serialize";
import { stylesById } from "./projects";
import { attachWaiting, galleryMedia } from "./galleryMedia";

/** Paid checkout and payouts: off until a payment provider is connected and MARKETPLACE_PAYMENTS=on is set. */
export function marketplacePaymentsOn(): boolean {
  const v = (process.env.MARKETPLACE_PAYMENTS || "").toLowerCase();
  return v === "on" || v === "true" || v === "1";
}

export const premiumSoon = () => new AppError("Premium templates open soon. Free templates work today, and we'll tell you the day Premium opens.", 402, "premium-soon");

/** Does this user own the right to use the template: it is free, it is theirs, or it is in their library? */
export async function canUseTemplate(userId: string, g: Pick<GalleryItem, "id" | "userId" | "priceCents">) {
  if (g.priceCents <= 0 || g.userId === userId) return true;
  return !!(await prisma.templateSave.findUnique({ where: { userId_galleryItemId: { userId, galleryItemId: g.id } } }));
}

/** The ids of the given templates that are in the user's library. */
export async function savedIds(userId: string | undefined, ids: string[]) {
  if (!userId || !ids.length) return new Set<string>();
  const rows = await prisma.templateSave.findMany({ where: { userId, galleryItemId: { in: ids } }, select: { galleryItemId: true } });
  return new Set(rows.map((r) => r.galleryItemId));
}

/** Gallery items as the app shows them, with likes and library saves for this user. */
export async function templatesOut(items: GalleryItem[], me: string) {
  const ids = items.map((i) => i.id);
  const [likes, saved, styles] = await Promise.all([
    me ? prisma.galleryLike.findMany({ where: { userId: me, galleryItemId: { in: ids } } }).then((r) => new Set(r.map((l) => l.galleryItemId))) : Promise.resolve(new Set<string>()),
    savedIds(me || undefined, ids),
    stylesById(items.map((g) => g.styleId)),
  ]);
  const shown = await attachWaiting(items.filter((g) => styles.has(g.styleId)));
  return Promise.all(shown.map(async (g) => ({ ...galleryOut(g, me, likes.has(g.id), styles.get(g.styleId), await galleryMedia(g)), saved: saved.has(g.id) })));
}

/** Put a template in the user's library. Free (or their own): saved now. Paid: checkout, off for now. */
export async function getTemplate(userId: string, id: string) {
  const g = await prisma.galleryItem.findUnique({ where: { id } });
  if (!g) throw notFound("That template is not on Explore any more.");
  if (!g.allowRecreate && g.userId !== userId) throw new AppError("The creator turned off using this one as a template.", 403, "no-recreate");
  const have = await prisma.templateSave.findUnique({ where: { userId_galleryItemId: { userId, galleryItemId: id } } });
  if (have) return { saved: true, already: true, item: (await templatesOut([g], userId))[0] };
  if (g.priceCents > 0 && g.userId !== userId) {
    // Checkout needs a payment provider; nothing is charged and nothing is saved until it is connected.
    // When a provider is connected, this is where its checkout page starts (MARKETPLACE_PAYMENTS=on).
    throw premiumSoon();
  }
  await prisma.$transaction([
    prisma.templateSave.createMany({ data: [{ userId, galleryItemId: id, paidCents: 0, creatorCents: 0 }], skipDuplicates: true }),
    prisma.galleryItem.update({ where: { id }, data: { gets: { increment: 1 } } }),
  ]);
  const fresh = await prisma.galleryItem.findUniqueOrThrow({ where: { id } });
  return { saved: true, already: false, item: (await templatesOut([fresh], userId))[0] };
}

/** Take a template out of the user's library (a bought one stays bought: only free saves can be removed). */
export async function forgetTemplate(userId: string, id: string) {
  const s = await prisma.templateSave.findUnique({ where: { userId_galleryItemId: { userId, galleryItemId: id } } });
  if (!s) return { ok: true };
  if (s.paidCents > 0) throw new AppError("You bought this template, so it stays in your library.", 400, "bought");
  await prisma.$transaction([
    prisma.templateSave.delete({ where: { userId_galleryItemId: { userId, galleryItemId: id } } }),
    prisma.galleryItem.updateMany({ where: { id, gets: { gt: 0 } }, data: { gets: { decrement: 1 } } }),
  ]);
  return { ok: true };
}

/** The user's library of templates, newest first. */
export async function myTemplates(userId: string) {
  const saves = await prisma.templateSave.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 300, include: { item: true } });
  const out = await templatesOut(saves.map((s) => s.item), userId);
  const at = new Map(saves.map((s) => [s.galleryItemId, s]));
  return out.map((t) => ({ ...t, savedAt: at.get(t.id)!.createdAt.getTime(), paidCents: at.get(t.id)!.paidCents }));
}

/** A creator sets any price on their own template (0 makes it free). */
export async function setTemplatePrice(userId: string, id: string, priceCents: number) {
  const g = await prisma.galleryItem.findUnique({ where: { id } });
  if (!g || g.userId !== userId) throw notFound("That template is not one of yours.");
  const u = await prisma.galleryItem.update({ where: { id }, data: { priceCents } });
  return (await templatesOut([u], userId))[0];
}

/** What a creator's templates earned: sales, their 85%, the balance and when it can go to their bank. */
export async function creatorEarnings(userId: string) {
  const items = await prisma.galleryItem.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 300 });
  const sales = items.length ? await prisma.templateSave.findMany({ where: { galleryItemId: { in: items.map((i) => i.id) }, paidCents: { gt: 0 } }, orderBy: { createdAt: "desc" }, take: 500 }) : [];
  const byItem = new Map<string, { sales: number; earned: number }>();
  for (const s of sales) { const a = byItem.get(s.galleryItemId) || { sales: 0, earned: 0 }; a.sales += 1; a.earned += s.creatorCents; byItem.set(s.galleryItemId, a); }
  const earnedCents = sales.reduce((n, s) => n + s.creatorCents, 0);
  const names = new Map(items.map((i) => [i.id, i.title]));
  return {
    paymentsOn: marketplacePaymentsOn(),
    creatorShare: MARKET_CREATOR_SHARE, rendrrShare: MARKET_RENDRR_SHARE, payoutMinCents: MARKET_PAYOUT_MIN_CENTS,
    earnedCents, balanceCents: earnedCents, sales: sales.length,
    uses: items.reduce((n, i) => n + i.recreates, 0), gets: items.reduce((n, i) => n + i.gets, 0),
    templates: items.map((i) => ({
      id: i.id, title: i.title, priceCents: i.priceCents, price: fmtPrice(i.priceCents), youGetCents: creatorCut(i.priceCents),
      gets: i.gets, uses: i.recreates, likes: i.likes, sales: byItem.get(i.id)?.sales ?? 0, earnedCents: byItem.get(i.id)?.earned ?? 0, at: i.createdAt.getTime(),
    })),
    recent: sales.slice(0, 20).map((s) => ({ id: s.galleryItemId, title: names.get(s.galleryItemId) ?? "", paidCents: s.paidCents, creatorCents: s.creatorCents, at: s.createdAt.getTime() })),
  };
}
