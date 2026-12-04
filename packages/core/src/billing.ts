// The billing state of an account from the database: its period, what it used in it, its storage, and whether
// something may happen now. The rules and numbers are in @rendrr/shared (billing.ts); this file only reads and writes.
import { prisma, type User } from "@rendrr/db";
import { cloudPriority, mayUse, PLAN_INFO, statement, TRIAL_DAYS, trialEndOf, trialOver, type Account, type Ask, type BillingStatus, type PeriodUsage, type PlanId, type Verdict } from "@rendrr/shared";
import { env } from "./env";

const DAY = 86_400_000;
const GB = 1024 ** 3;

export const planOf = (u: Pick<User, "plan">): PlanId => (u.plan === "starter" || u.plan === "comp" ? u.plan : "trial");

/** Blocking is on when payments are set up (a Stripe key), unless BILLING_ENFORCE=off; BILLING_ENFORCE=on forces it. */
export function billingEnforced(): boolean {
  const v = (process.env.BILLING_ENFORCE || "").toLowerCase();
  if (v === "on" || v === "true" || v === "1") return true;
  if (v === "off" || v === "false" || v === "0") return false;
  return !!env().STRIPE_SECRET_KEY;
}

/** Admins: role "admin", or an email in ADMIN_EMAILS (comma separated). */
export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}
export const isAdmin = (u: Pick<User, "role" | "email">) => u.role === "admin" || adminEmails().includes((u.email || "").toLowerCase());

/**
 * The day the 7-day Free plan went live (TRIAL_FRESH_START, an ISO date; "off" for none). Accounts made before it get
 * their 7 days from it, so nobody already using Rendrr is locked at once. Default: Dec 1 2026, India time (launch).
 */
export function trialFreshStart(): Date | null {
  const v = (process.env.TRIAL_FRESH_START ?? "2026-12-01T00:00:00+05:30").trim();
  if (!v || v === "off" || v === "0") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** When this account's Free plan ends (with the fresh start for older accounts). */
export const trialEndsFor = (u: Pick<User, "trialEndsAt" | "createdAt">) => trialEndOf(u, trialFreshStart());

/** The Free plan's 7 days are over and no plan was started: the account is locked (while billing is enforced).
 *  Admins never are. */
export function lockedNow(u: Pick<User, "plan" | "billingStatus" | "trialEndsAt" | "createdAt" | "role" | "email">, now = new Date()): boolean {
  if (isAdmin(u) || planOf(u) !== "trial") return false;
  return trialOver({ plan: "trial", status: u.billingStatus as BillingStatus, trialEndsAt: trialEndsFor(u) }, now);
}

/**
 * The period the account is in now: the trial's 7 days, the Stripe subscription's period, or 30-day periods for a
 * granted (comp) plan, rolled forward and saved when one has ended.
 */
export async function currentPeriod(u: User, now = new Date()): Promise<{ start: Date; end: Date; user: User }> {
  const plan = planOf(u);
  if (plan === "trial") {
    const end = trialEndsFor(u);
    // An older account on its fresh 7 days: counted from the day the Free plan went live.
    const start = end.getTime() > u.trialEndsAt.getTime() ? new Date(end.getTime() - TRIAL_DAYS * DAY) : u.periodStart;
    return { start, end, user: u };
  }
  if (u.periodEnd.getTime() > now.getTime()) return { start: u.periodStart, end: u.periodEnd, user: u };
  if (plan === "starter" && u.stripeSubscriptionId) {
    // Stripe moves the period (webhook); until it does, the next 30 days.
  }
  let start = u.periodEnd;
  while (start.getTime() + 30 * DAY <= now.getTime()) start = new Date(start.getTime() + 30 * DAY);
  const end = new Date(start.getTime() + 30 * DAY);
  const user = await prisma.user.update({ where: { id: u.id }, data: { periodStart: start, periodEnd: end, billingNotes: {} } });
  return { start, end, user };
}

/** Bytes kept for a user now, by kind (what the storage bill and the admin panel count). */
export async function storageBytes(userId: string): Promise<{ total: number; byKind: Record<string, number> }> {
  const now = new Date();
  const [proxies, previews, finals, originals, sounds, luts, fonts] = await Promise.all([
    prisma.video.aggregate({ where: { userId, status: { not: "expired" } }, _sum: { previewSizeBytes: true } }),
    prisma.render.aggregate({ where: { userId, kind: "preview", outputKey: { not: null } }, _sum: { sizeBytes: true } }),
    prisma.render.aggregate({ where: { userId, kind: "final", outputKey: { not: null } }, _sum: { sizeBytes: true } }),
    prisma.tempOriginal.aggregate({ where: { video: { userId }, completed: true, expiresAt: { gt: now } }, _sum: { sizeBytes: true } }),
    prisma.sound.aggregate({ where: { userId }, _sum: { sizeBytes: true } }),
    prisma.lut.aggregate({ where: { userId }, _sum: { size: true } }),
    prisma.font.aggregate({ where: { userId }, _sum: { size: true } }),
  ]);
  const byKind = {
    footage: Number(proxies._sum.previewSizeBytes ?? 0),
    previews: Number(previews._sum.sizeBytes ?? 0),
    finals: Number(finals._sum.sizeBytes ?? 0),
    originals: Number(originals._sum.sizeBytes ?? 0),
    audio: Number(sounds._sum.sizeBytes ?? 0),
    other: Number(luts._sum.size ?? 0) + Number(fonts._sum.size ?? 0),
  };
  return { total: Object.values(byKind).reduce((s, n) => s + n, 0), byKind };
}

/** What the account used between two dates (billable minutes; storage one value a day from the daily snapshots). */
export async function periodUsage(userId: string, start: Date, end: Date, storageGBNow?: number): Promise<PeriodUsage> {
  const rows = await prisma.usageRecord.groupBy({ by: ["metric"], where: { userId, createdAt: { gte: start, lt: end }, metric: { in: ["export", "preview", "footage"] } }, _sum: { billable: true } });
  const sum = (m: string) => rows.find((r) => r.metric === m)?._sum.billable ?? 0;
  const days = await prisma.usageRecord.findMany({ where: { userId, metric: "storage", createdAt: { gte: start, lt: end } }, select: { billable: true }, orderBy: { createdAt: "asc" } });
  const now = storageGBNow ?? (await storageBytes(userId)).total / GB;
  const cloud = await cloudUsage(userId, start, end);
  return { exportMinutes: sum("export"), previewMinutes: sum("preview"), footageMinutes: sum("footage"), storageGbByDay: days.map((d) => d.billable), storageGBNow: now, ...cloud };
}

/** Footage from the user's own computer (an upload, the Rendrr app's own copy) or made in Rendrr: free on Free. */
export const footageFromComputer = (source?: string | null) => source === "upload" || source === "local" || source === "canvas" || source === "placeholder";

/**
 * What was made on Rendrr's cloud between two dates (the Free plan's pool): renders that did not run on the user's
 * computer (their counted minutes), and footage from Google Drive or other cloud storage (its length).
 */
export async function cloudUsage(userId: string, start: Date, end: Date): Promise<{ cloudRenderMinutes: number; cloudFootageMinutes: number }> {
  const rows = await prisma.usageRecord.findMany({ where: { userId, createdAt: { gte: start, lt: end }, metric: { in: ["export", "preview", "footage"] } }, select: { metric: true, quantity: true, billable: true, meta: true } });
  let renders = 0, footage = 0;
  for (const r of rows) {
    const m = (r.meta || {}) as { on?: string; source?: string };
    if (r.metric === "footage") { if (!footageFromComputer(m.source)) footage += r.quantity; }
    else if (m.on !== "mac") renders += r.billable;
  }
  return { cloudRenderMinutes: Math.round(renders * 1000) / 1000, cloudFootageMinutes: Math.round(footage * 1000) / 1000 };
}

export function accountOf(u: User): Account {
  const plan = planOf(u);
  const trialEndsAt = plan === "trial" ? trialEndsFor(u) : u.trialEndsAt;
  const status = (plan === "trial" && trialEndsAt.getTime() <= Date.now() ? "expired" : u.billingStatus) as BillingStatus;
  return {
    plan, status, trialEndsAt, spendLimitCents: u.spendLimitCents,
    canPay: plan === "starter" && status === "active" && !!u.stripeSubscriptionId,
    bonusExportMinutes: u.bonusExportMinutes, bonusFootageMinutes: u.bonusFootageMinutes,
  };
}

/** The account's bill so far this period. */
export async function currentStatement(userId: string) {
  const u0 = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const { start, end, user } = await currentPeriod(u0);
  const usage = await periodUsage(userId, start, end);
  const acct = accountOf(user);
  return { user, start, end, usage, account: acct, statement: statement(acct.plan, usage, { exportMinutes: user.bonusExportMinutes, footageMinutes: user.bonusFootageMinutes }) };
}

export type Check = Verdict & { enforced: boolean };

/**
 * May the user do this now? Always answers; whether a "no" stops anything is billingEnforced() (the caller throws on
 * { ok: false, enforced: true }). A "no" while not enforced is logged, so the admin panel can show who would be stopped.
 */
export async function checkUsage(userId: string, ask: Ask): Promise<Check> {
  const { usage, account } = await currentStatement(userId);
  const v = mayUse(account, usage, ask);
  const enforced = billingEnforced();
  if (!v.ok && !enforced) console.log(`[billing] would stop ${userId}: ${v.code} (${ask.metric} ${ask.minutes} min)`);
  return { ...v, enforced };
}

/** Before a render runs on Rendrr's cloud (the user's computer did not take it): the Free plan's cloud minutes. Other
 *  plans were checked when the render was asked for, so they are not checked again here. */
export async function cloudRenderCheck(userId: string, ask: Omit<Ask, "on">): Promise<Check> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { plan: true } });
  if (!u || planOf(u) !== "trial") return { ok: true, enforced: billingEnforced() };
  return checkUsage(userId, { ...ask, on: "cloud" });
}

/** One usage row; a second one for the same (metric, refId) is ignored, so retried jobs never bill twice. */
/**
 * Local-first billing (off until LOCAL_RENDERS_FREE=1 is set on the worker): a render made on the user's own Mac or
 * PC costs Rendrr nothing, so it is still recorded (for the user's stats) but bills 0 minutes. Only renders made on
 * Rendrr's cloud count toward the plan's allowance and the pay-as-you-go charge after it, on the next bill.
 */
export function localRendersFree(): boolean { return process.env.LOCAL_RENDERS_FREE === "1"; }
export function billableMinutes(o: { minutes: number; multiplier?: number; on: "mac" | "cloud"; localFree?: boolean }): number {
  if ((o.localFree ?? localRendersFree()) && o.on === "mac") return 0;
  return o.minutes * (o.multiplier ?? 1);
}

export async function recordUsage(r: { userId: string; metric: "export" | "preview" | "footage" | "storage"; quantity: number; billable?: number; refId: string; meta?: Record<string, unknown>; at?: Date }) {
  try {
    await prisma.usageRecord.createMany({
      data: [{ userId: r.userId, metric: r.metric, quantity: r.quantity, billable: r.billable ?? r.quantity, refId: r.refId, meta: (r.meta ?? {}) as object, ...(r.at ? { createdAt: r.at } : {}) }],
      skipDuplicates: true,
    });
  } catch (e) { console.error("[billing] usage not recorded:", (e as Error).message); }
}

/** A new account's trial: 7 days from now. */
export function trialFields(now = new Date()) {
  const end = new Date(now.getTime() + TRIAL_DAYS * DAY);
  return { plan: "trial", billingStatus: "trialing", trialEndsAt: end, periodStart: now, periodEnd: end, storageLimitGB: PLAN_INFO.trial.allowance!.storageGB };
}

/** Today's storage for every user: a snapshot row and the day's storage usage (GB). Run once a day. */
export async function snapshotStorage(day = new Date()): Promise<number> {
  const key = day.toISOString().slice(0, 10);
  const users = await prisma.user.findMany({ select: { id: true } });
  for (const { id } of users) {
    const s = await storageBytes(id);
    await prisma.storageSnapshot.upsert({ where: { userId_day: { userId: id, day: key } }, create: { userId: id, day: key, bytes: BigInt(Math.round(s.total)), byKind: s.byKind }, update: { bytes: BigInt(Math.round(s.total)), byKind: s.byKind } });
    await recordUsage({ userId: id, metric: "storage", quantity: s.total / GB, refId: `${id}:${key}`, meta: { byKind: s.byKind }, at: new Date(`${key}T12:00:00Z`) });
  }
  return users.length;
}

/** A render's place in the cloud's line, by its owner's plan (Studio first, then Agency, then the rest). */
export async function renderPriority(userId: string): Promise<number> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { plan: true } }).catch(() => null);
  return cloudPriority(u?.plan);
}
