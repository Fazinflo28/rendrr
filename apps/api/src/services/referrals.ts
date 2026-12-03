// Refer and earn, the creator program and payouts.
//
// Refer and earn: every account has an 8-character code. A new account that adds it (on the onboarding's "A friend"
// step, from a ?ref= link, or on the Refer and earn page within REFERRAL_CLAIM_DAYS) is the referrer's friend: its
// Editor Pro starts with REFERRAL_FREE_DAYS free (a Stripe trial), and the referrer earns REFERRAL_REWARD_CENTS when
// the friend's first paid Editor Pro bill goes through. Unlimited friends.
// Creator program: a creator adds video links to their open set; at CREATOR_BATCH_SIZE they send it. Rendrr's team
// counts each video's views and checks it fully promotes Rendrr; a set is approved (CREATOR_BATCH_CENTS earned) only
// when every video has CREATOR_MIN_VIEWS views or more and promotes Rendrr. Rejected sets pay nothing; a set sent back
// opens again so a video can be swapped.
// Payouts: what is earned and not paid yet is the balance; an admin sends it and marks it paid (one Payout row).
import { randomInt } from "node:crypto";
import { AppError } from "@rendrr/core";
import { prisma, type Prisma } from "@rendrr/db";
import { shareSignals } from "./signupGuard";
import {
  CREATOR_BATCH_CENTS, CREATOR_BATCH_SIZE, CREATOR_MIN_VIEWS, normalReferralCode, normalVideoUrl, REFERRAL_ALPHABET, REFERRAL_CLAIM_DAYS,
  REFERRAL_CODE_LENGTH, REFERRAL_FREE_DAYS, REFERRAL_REWARD_CENTS,
} from "@rendrr/shared";

const DAY = 86_400_000;
const ms = (d: Date | null | undefined) => (d ? d.getTime() : null);

export function newReferralCode(): string {
  let s = "";
  for (let i = 0; i < REFERRAL_CODE_LENGTH; i++) s += REFERRAL_ALPHABET[randomInt(REFERRAL_ALPHABET.length)];
  return s;
}

/** The account's code, made the first time it is asked for (a clash with another account's: a new one). */
export async function ensureReferralCode(userId: string): Promise<string> {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { referralCode: true } });
  if (u.referralCode) return u.referralCode;
  for (let i = 0; i < 6; i++) {
    const code = newReferralCode();
    const r = await prisma.user.updateMany({ where: { id: userId, referralCode: null }, data: { referralCode: code } }).catch(() => null);
    if (r?.count) return code;
    const again = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { referralCode: true } });
    if (again.referralCode) return again.referralCode;
  }
  throw new AppError("Could not make your referral code. Try again.", 500);
}

/** Whether this account can still add a friend's code, and why not. */
async function claimBlock(userId: string): Promise<string | null> {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { createdAt: true, stripeSubscriptionId: true, plan: true, referredBy: { select: { id: true } } } });
  if (u.referredBy) return "This account already has a friend's code.";
  if (u.stripeSubscriptionId || u.plan === "starter") return "Referral codes are for new accounts that have not started a plan yet.";
  if (Date.now() - u.createdAt.getTime() > REFERRAL_CLAIM_DAYS * DAY) return `Referral codes can be added in an account's first ${REFERRAL_CLAIM_DAYS} days.`;
  return null;
}

/** Adds a friend's code to a new account. Returns the referral, or throws with what is wrong. */
export async function claimReferral(userId: string, raw: string) {
  const code = normalReferralCode(raw);
  if (code.length !== REFERRAL_CODE_LENGTH) throw new AppError("A referral code is 8 letters and numbers.", 400, "referral_code");
  const owner = await prisma.user.findUnique({ where: { referralCode: code }, select: { id: true, email: true, name: true } });
  if (!owner) throw new AppError("That referral code is not on any Rendrr account. Check it with your friend.", 400, "referral_code");
  if (owner.id === userId) throw new AppError("That is your own code. Share it with friends instead.", 400, "referral_self");
  const me = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
  if (me.email && owner.email && me.email.toLowerCase() === owner.email.toLowerCase()) throw new AppError("That is your own code. Share it with friends instead.", 400, "referral_self");
  const existing = await prisma.referral.findUnique({ where: { referredId: userId } });
  if (existing) { if (existing.referrerId === owner.id) return existing; throw new AppError("This account already has a friend's code.", 400, "referral_taken"); }
  const block = await claimBlock(userId);
  if (block) throw new AppError(block, 400, "referral_closed");
  if (await shareSignals(userId, owner.id)) throw new AppError("That code is from an account on this same device or network, so it cannot be used here.", 400, "referral_same_person");
  try {
    const r = await prisma.referral.create({ data: { referrerId: owner.id, referredId: userId, code } });
    await prisma.user.update({ where: { id: userId }, data: { referredById: owner.id } });
    return r;
  } catch {
    const r = await prisma.referral.findUnique({ where: { referredId: userId } });
    if (r) return r;
    throw new AppError("That code did not save. Try again.", 500);
  }
}

/** Takes a friend's code off an account, while it gave nothing yet (no free month started, nothing earned). */
export async function dropReferral(userId: string) {
  const r = await prisma.referral.findUnique({ where: { referredId: userId } });
  if (!r || r.freeMonthAt || r.paidAt) return;
  await prisma.referral.delete({ where: { id: r.id } });
  await prisma.user.update({ where: { id: userId }, data: { referredById: null } });
}

// ---------------- Stripe's side ----------------

/** Days free to put on this account's first Editor Pro checkout: a referred friend's free month, once. */
export async function freeTrialDaysFor(userId: string): Promise<number> {
  const r = await prisma.referral.findUnique({ where: { referredId: userId }, select: { freeMonthAt: true, referred: { select: { stripeSubscriptionId: true } } } });
  return r && !r.freeMonthAt && !r.referred.stripeSubscriptionId ? REFERRAL_FREE_DAYS : 0;
}
/** The friend's subscription started (on its free month). */
export async function markFreeMonth(userId: string) {
  await prisma.referral.updateMany({ where: { referredId: userId, freeMonthAt: null }, data: { freeMonthAt: new Date() } });
}
/** The friend's first paid Editor Pro bill: the referrer earns, once. */
export async function rewardReferrer(userId: string, amountPaidCents: number) {
  if (amountPaidCents <= 0) return false;
  // Two accounts of one person (they came to share a device or network): no reward.
  const r0 = await prisma.referral.findUnique({ where: { referredId: userId }, select: { referrerId: true, paidAt: true } });
  if (!r0 || r0.paidAt) return false;
  if (await shareSignals(userId, r0.referrerId)) return false;
  const r = await prisma.referral.updateMany({ where: { referredId: userId, paidAt: null }, data: { paidAt: new Date(), rewardCents: REFERRAL_REWARD_CENTS } });
  return r.count > 0;
}

// ---------------- earnings ----------------

type Earned = { referralCents: number; creatorCents: number; earnedCents: number; paidCents: number; balanceCents: number };
async function earnings(userId: string): Promise<Earned> {
  const [refs, sets, paid] = await Promise.all([
    prisma.referral.aggregate({ where: { referrerId: userId, paidAt: { not: null } }, _sum: { rewardCents: true } }),
    prisma.creatorBatch.aggregate({ where: { userId, status: "approved" }, _sum: { amountCents: true } }),
    prisma.payout.aggregate({ where: { userId }, _sum: { amountCents: true } }),
  ]);
  const referralCents = refs._sum.rewardCents ?? 0, creatorCents = sets._sum.amountCents ?? 0, paidCents = paid._sum.amountCents ?? 0;
  return { referralCents, creatorCents, earnedCents: referralCents + creatorCents, paidCents, balanceCents: Math.max(0, referralCents + creatorCents - paidCents) };
}
const payoutTo = (settings: unknown) => String(((settings ?? {}) as { payoutTo?: string }).payoutTo ?? "");

/** A friend as the referrer sees them: first name and an initial only. */
const shortName = (name: string, email: string) => {
  const parts = (name || email.split("@")[0] || "A friend").trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
};

/** The Refer and earn page. */
export async function referralDashboard(userId: string) {
  const code = await ensureReferralCode(userId);
  const [friends, mine, money, me, payouts] = await Promise.all([
    prisma.referral.findMany({ where: { referrerId: userId }, orderBy: { createdAt: "desc" }, take: 500, include: { referred: { select: { name: true, email: true, plan: true, billingStatus: true } } } }),
    prisma.referral.findUnique({ where: { referredId: userId }, include: { referrer: { select: { name: true, email: true } } } }),
    earnings(userId),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { settings: true } }),
    prisma.payout.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  const block = mine ? null : await claimBlock(userId);
  return {
    code, rewardCents: REFERRAL_REWARD_CENTS, freeDays: REFERRAL_FREE_DAYS,
    friends: friends.map((r) => ({
      id: r.id, name: shortName(r.referred.name, r.referred.email), joinedAt: ms(r.createdAt), freeMonthAt: ms(r.freeMonthAt), paidAt: ms(r.paidAt), rewardCents: r.rewardCents,
      state: r.paidAt ? "paid" : r.freeMonthAt ? "free_month" : "signed_up", paidOut: !!r.payoutId,
    })),
    counts: { signedUp: friends.length, onPlan: friends.filter((r) => r.freeMonthAt || r.paidAt).length, paid: friends.filter((r) => r.paidAt).length },
    referredBy: mine ? { name: shortName(mine.referrer.name, mine.referrer.email), freeMonthAt: ms(mine.freeMonthAt) } : null,
    canClaim: !mine && !block, ...money, payoutTo: payoutTo(me.settings),
    payouts: payouts.map((p) => ({ id: p.id, amountCents: p.amountCents, method: p.method, createdAt: ms(p.createdAt) })),
  };
}

export async function setPayoutTo(userId: string, to: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { settings: true } });
  await prisma.user.update({ where: { id: userId }, data: { settings: { ...((u.settings ?? {}) as object), payoutTo: to } as Prisma.InputJsonValue } });
  return { payoutTo: to };
}

// ---------------- creator program ----------------

const videoOut = (v: { id: string; url: string; platform: string; views: number | null; promotes: boolean | null; createdAt: Date }) => ({
  id: v.id, url: v.url, platform: v.platform, views: v.views, promotes: v.promotes, createdAt: ms(v.createdAt),
  ok: v.views == null || v.promotes == null ? null : v.views >= CREATOR_MIN_VIEWS && v.promotes,
});
type BatchRow = Prisma.CreatorBatchGetPayload<{ include: { videos: true } }>;
const batchOut = (b: BatchRow) => ({
  id: b.id, status: b.payoutId && b.status === "approved" ? "paid" : b.status, amountCents: b.amountCents, note: b.note,
  sentAt: ms(b.sentAt), reviewedAt: ms(b.reviewedAt), createdAt: ms(b.createdAt), videos: [...b.videos].sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime()).map(videoOut),
});

async function openBatch(userId: string) {
  return (await prisma.creatorBatch.findFirst({ where: { userId, status: "draft" }, orderBy: { createdAt: "asc" }, include: { videos: true } }))
    ?? (await prisma.creatorBatch.create({ data: { userId }, include: { videos: true } }));
}

export async function creatorProgram(userId: string) {
  const [sets, money, me] = await Promise.all([
    prisma.creatorBatch.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 100, include: { videos: true } }),
    earnings(userId),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { settings: true } }),
  ]);
  const draft = sets.find((b) => b.status === "draft") ?? null;
  return {
    rules: { batchSize: CREATOR_BATCH_SIZE, minViews: CREATOR_MIN_VIEWS, batchCents: CREATOR_BATCH_CENTS, perVideoCents: CREATOR_BATCH_CENTS / CREATOR_BATCH_SIZE },
    open: draft ? batchOut(draft) : null,
    sets: sets.filter((b) => b.status !== "draft").map(batchOut),
    ...money, payoutTo: payoutTo(me.settings),
  };
}

export async function addCreatorVideo(userId: string, raw: string) {
  const n = normalVideoUrl(raw);
  if (!n) throw new AppError("That is not a video link. Paste the link to the post.", 400, "creator_url");
  const b = await openBatch(userId);
  if (b.videos.length >= CREATOR_BATCH_SIZE) throw new AppError(`This set has ${CREATOR_BATCH_SIZE} videos already. Send it for review first.`, 400, "creator_full");
  const dup = await prisma.creatorVideo.findUnique({ where: { url: n.url } });
  if (dup) throw new AppError(dup.userId === userId ? "You sent this video already." : "This video was sent to the program already.", 400, "creator_dup");
  try { await prisma.creatorVideo.create({ data: { userId, batchId: b.id, url: n.url, platform: n.platform } }); }
  catch { throw new AppError("This video was sent to the program already.", 400, "creator_dup"); }
  return creatorProgram(userId);
}

export async function removeCreatorVideo(userId: string, id: string) {
  const v = await prisma.creatorVideo.findFirst({ where: { id, userId }, include: { batch: true } });
  if (!v) throw new AppError("That video is gone.", 404);
  if (v.batch.status !== "draft") throw new AppError("This set is with Rendrr's team already.", 400, "creator_sent");
  await prisma.creatorVideo.delete({ where: { id } });
  return creatorProgram(userId);
}

export async function sendCreatorBatch(userId: string) {
  const b = await prisma.creatorBatch.findFirst({ where: { userId, status: "draft" }, include: { videos: true } });
  if (!b || b.videos.length < CREATOR_BATCH_SIZE) throw new AppError(`Add ${CREATOR_BATCH_SIZE} videos to the set first.`, 400, "creator_short");
  await prisma.creatorBatch.update({ where: { id: b.id }, data: { status: "review", sentAt: new Date(), note: "" } });
  return creatorProgram(userId);
}

// ---------------- admin ----------------

const who = (u: { id: string; name: string; email: string }) => ({ id: u.id, name: u.name, email: u.email });

export async function adminCreatorQueue(status = "review") {
  const rows = await prisma.creatorBatch.findMany({
    where: status === "all" ? { status: { not: "draft" } } : { status }, orderBy: [{ sentAt: "asc" }, { createdAt: "asc" }], take: 200,
    include: { videos: true, user: { select: { id: true, name: true, email: true } } },
  });
  const counts = await prisma.creatorBatch.groupBy({ by: ["status"], _count: true });
  return { counts: Object.fromEntries(counts.map((c) => [c.status, c._count])), sets: rows.map((b) => ({ ...batchOut(b), user: who(b.user) })), minViews: CREATOR_MIN_VIEWS, batchSize: CREATOR_BATCH_SIZE };
}

export async function adminReviewVideo(id: string, patch: { views?: number | null; promotes?: boolean | null }) {
  const v = await prisma.creatorVideo.findUnique({ where: { id }, include: { batch: true } });
  if (!v) throw new AppError("That video is gone.", 404);
  if (v.batch.status !== "review") throw new AppError("That set is not waiting for review.", 400);
  return videoOut(await prisma.creatorVideo.update({ where: { id }, data: patch }));
}

export async function adminDecideBatch(adminId: string, id: string, decision: "approve" | "reject" | "return", note = "") {
  const b = await prisma.creatorBatch.findUnique({ where: { id }, include: { videos: true } });
  if (!b) throw new AppError("That set is gone.", 404);
  if (b.status !== "review") throw new AppError("That set is not waiting for review.", 400);
  if (decision === "approve") {
    if (b.videos.length < CREATOR_BATCH_SIZE) throw new AppError(`A set needs ${CREATOR_BATCH_SIZE} videos.`, 400);
    const short = b.videos.filter((v) => v.views == null || v.views < CREATOR_MIN_VIEWS || v.promotes !== true);
    if (short.length) throw new AppError(`${short.length} of the videos ${short.length === 1 ? "does" : "do"} not pass yet: every video needs its views counted (${CREATOR_MIN_VIEWS.toLocaleString("en")} or more) and to promote Rendrr.`, 400, "creator_short");
  }
  const status = decision === "approve" ? "approved" : decision === "reject" ? "rejected" : "draft";
  const updated = await prisma.creatorBatch.update({ where: { id }, data: { status, note, reviewedAt: new Date(), amountCents: decision === "approve" ? CREATOR_BATCH_CENTS : 0 }, include: { videos: true } });
  await prisma.adminAction.create({ data: { adminId, targetId: b.userId, action: `creator.${decision}`, meta: { batchId: id, ...(note ? { reason: note } : {}) } } });
  return batchOut(updated);
}

/** Everyone with money waiting, and the referral totals. */
export async function adminPayouts() {
  const [refs, sets, paid, top] = await Promise.all([
    prisma.referral.groupBy({ by: ["referrerId"], where: { paidAt: { not: null } }, _sum: { rewardCents: true } }),
    prisma.creatorBatch.groupBy({ by: ["userId"], where: { status: "approved" }, _sum: { amountCents: true } }),
    prisma.payout.groupBy({ by: ["userId"], _sum: { amountCents: true } }),
    prisma.referral.groupBy({ by: ["referrerId"], _count: true, orderBy: { _count: { referrerId: "desc" } }, take: 20 }),
  ]);
  const owed = new Map<string, { referralCents: number; creatorCents: number; paidCents: number }>();
  const at = (id: string) => owed.get(id) ?? (owed.set(id, { referralCents: 0, creatorCents: 0, paidCents: 0 }), owed.get(id)!);
  for (const r of refs) at(r.referrerId).referralCents += r._sum.rewardCents ?? 0;
  for (const s of sets) at(s.userId).creatorCents += s._sum.amountCents ?? 0;
  for (const p of paid) at(p.userId).paidCents += p._sum.amountCents ?? 0;
  const ids = [...new Set([...owed.keys(), ...top.map((t) => t.referrerId)])];
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true, settings: true, referralCode: true } });
  const byId = new Map(users.map((u) => [u.id, u]));
  const waiting = [...owed.entries()].map(([id, o]) => ({ user: byId.get(id) ? who(byId.get(id)!) : { id, name: "", email: "" }, payoutTo: payoutTo(byId.get(id)?.settings), ...o, balanceCents: o.referralCents + o.creatorCents - o.paidCents }))
    .filter((x) => x.balanceCents > 0).sort((a, b) => b.balanceCents - a.balanceCents);
  const [all, onPlan, paidFriends] = await Promise.all([prisma.referral.count(), prisma.referral.count({ where: { OR: [{ freeMonthAt: { not: null } }, { paidAt: { not: null } }] } }), prisma.referral.count({ where: { paidAt: { not: null } } })]);
  return {
    waiting, totals: { referrals: all, onPlan, paid: paidFriends },
    topReferrers: top.map((t) => ({ user: byId.get(t.referrerId) ? who(byId.get(t.referrerId)!) : { id: t.referrerId, name: "", email: "" }, code: byId.get(t.referrerId)?.referralCode ?? "", friends: t._count })),
  };
}

/** Marks a user's whole balance as sent. */
export async function adminMarkPaid(adminId: string, userId: string, o: { method?: string; note?: string }) {
  const money = await earnings(userId);
  if (money.balanceCents <= 0) throw new AppError("Nothing is waiting for this user.", 400);
  const p = await prisma.payout.create({ data: { userId, amountCents: money.balanceCents, method: o.method ?? "", note: o.note ?? "", adminId } });
  await prisma.referral.updateMany({ where: { referrerId: userId, paidAt: { not: null }, payoutId: null }, data: { payoutId: p.id } });
  await prisma.creatorBatch.updateMany({ where: { userId, status: "approved", payoutId: null }, data: { payoutId: p.id } });
  await prisma.adminAction.create({ data: { adminId, targetId: userId, action: "payout", meta: { amountCents: p.amountCents, ...(o.method ? { method: o.method } : {}), ...(o.note ? { reason: o.note } : {}) } } });
  return { id: p.id, amountCents: p.amountCents };
}
