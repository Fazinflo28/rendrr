import { billingEnforced, env, internalSecrets, lockedNow, isSupabaseLogin, isSupabaseToken, safeEqual, supabaseConfigured, supabaseLoginById, trialFields, unauthorized, verifySupabaseToken, AppError, type SupabaseLogin } from "@rendrr/core";
import { TRIAL_ENDED } from "@rendrr/shared";
import { prisma, type User } from "@rendrr/db";
import type { FastifyReply, FastifyRequest } from "fastify";
import { newReferralCode } from "./services/referrals";
import { assertNewAccountAllowed, emailKey, recordSignals, signalsOf, type Signals } from "./services/signupGuard";

const NO_SIGNALS: Signals = { ip: null, device: null, fp: null, mobile: false };

export type ReqUser = Pick<User, "id" | "clerkId" | "email" | "name">;
export type AiClient = "claude" | "chatgpt" | null;
declare module "fastify" {
  interface FastifyRequest { user?: ReqUser; loginId?: string; ai?: AiClient; aiName?: string } // loginId: the login who called ("sb:<id>")
}

const cache = new Map<string, { user: ReqUser; until: number }>();

const SELECT = { id: true, clerkId: true, email: true, name: true } as const;

/**
 * Finds the Rendrr user for a login: its own account, or the account this login was linked to (UserLogin).
 * A login Rendrr has never seen opens the account that already has its verified email (the website and the AI
 * connector then always share one account); otherwise it gets a new account (and a first folder).
 */
/** Who a Supabase login is: its email, name and its email if verified. (Old Clerk logins already have accounts.) */
async function loginProfile(loginId: string, hint?: SupabaseLogin | null): Promise<{ email: string; name: string; verified: string | null }> {
  if (!isSupabaseLogin(loginId)) throw unauthorized("Please log in again.");
  // The secret key knows when the email was confirmed; without it, what the checked token says.
  const p = (await supabaseLoginById(loginId).catch(() => null)) ?? hint ?? null;
  if (!p) throw unauthorized("Please log in again.");
  const email = p.email || "";
  return { email, name: p.name || email.split("@")[0] || "You", verified: p.emailVerified ? email : null };
}

/** Sign ups are invite only while SIGNUP_ALLOWLIST lists emails (a new account for any other email is refused). */
export function mayOpenAccount(email: string): boolean {
  const allow = (env().SIGNUP_ALLOWLIST || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return !allow.length || allow.includes(email.trim().toLowerCase());
}

export async function ensureUser(clerkId: string, hint?: SupabaseLogin | null, signals?: Signals | null): Promise<ReqUser> {
  const c = cache.get(clerkId);
  if (c && c.until > Date.now()) return c.user;
  let u = await prisma.user.findUnique({ where: { clerkId }, select: SELECT });
  if (!u) u = (await prisma.userLogin.findUnique({ where: { clerkId }, select: { user: { select: SELECT } } }))?.user ?? null;
  if (!u) {
    const { email, name, verified: same } = await loginProfile(clerkId, hint);
    const owner = same ? await sameEmailAccount(same) : null;
    if (owner) {
      await prisma.userLogin.upsert({ where: { clerkId }, create: { clerkId, userId: owner.id }, update: { userId: owner.id } });
      cache.set(clerkId, { user: owner, until: Date.now() + 60_000 });
      return owner;
    }
    if (!mayOpenAccount(email)) throw new AppError("Sign ups are invite only for now.", 403, "invite-only");
    // One account per person: not another account's email (aliases too), device, fingerprint or network.
    await assertNewAccountAllowed(email, signals ?? NO_SIGNALS);
    try {
      u = await prisma.user.create({ data: { clerkId, email, emailKey: email ? emailKey(email) : null, name, referralCode: newReferralCode(), ...trialFields() }, select: SELECT });
      if (signals) await recordSignals(u.id, signals);
    } catch {
      // Two first requests at once: the other one created it.
      u = await prisma.user.findUniqueOrThrow({ where: { clerkId }, select: SELECT });
    }
    const existing = await prisma.folder.count({ where: { userId: u.id } });
    if (!existing) await prisma.folder.create({ data: { userId: u.id, name: "My edits", workspace: `${name.split(" ")[0]}'s Workspace`, cover: 1 } });
  }
  cache.set(clerkId, { user: u, until: Date.now() + 60_000 });
  return u;
}
export function forgetUser(clerkId: string) { cache.delete(clerkId); }

/** The account a verified email opens: the one with videos or edits in it, else the oldest. */
async function sameEmailAccount(email: string): Promise<ReqUser | null> {
  const users = await prisma.user.findMany({ where: { email: { equals: email, mode: "insensitive" } }, orderBy: { createdAt: "asc" }, take: 5, select: SELECT });
  for (const u of users) if ((await prisma.video.count({ where: { userId: u.id } })) + (await prisma.project.count({ where: { userId: u.id } })) > 0) return u;
  return users[0] ?? null;
}

// When each account was last seen (the admin panel's "last active"), written at most every 5 minutes per account.
const seen = new Map<string, number>();
function touch(userId: string) {
  const now = Date.now();
  if (now - (seen.get(userId) ?? 0) < 5 * 60_000) return;
  seen.set(userId, now);
  void prisma.user.update({ where: { id: userId }, data: { lastActiveAt: new Date(now) } }).catch(() => {});
}

/** Web app: a Supabase session token. MCP server: internal secret + the login it verified. */
export async function authenticate(req: FastifyRequest, reply: FastifyReply) {
  await authenticateInner(req, reply);
  if (req.user) { touch(req.user.id); await assertNotLocked(req); }
}

// The 7-day Free plan over and no plan started: the account is locked. Only while billing is enforced (off until
// payments are switched on: nothing changes before that). What a locked account may still do: see its profile,
// settings and logins, Usage & billing and the plans, start a plan, sign in and out, and the admin panel (admins are
// never locked). Everything else (edits, renders, footage, the AI's tools, the Rendrr app's work) is refused with the
// reason, which the web app, the Rendrr app and the AI show as it is.
const LOCK_OPEN = [/^\/billing(\/|$)/, /^\/admin(\/|$)/, /^\/auth\//, /^\/account\/(profile|settings|usage|logins)(\/|$)/, /^\/connect$/, /^\/internal\/(whoami|app-config)$/];
const lockSeen = new Map<string, { locked: boolean; until: number }>();
export function forgetLock(userId: string) { lockSeen.delete(userId); }
async function assertNotLocked(req: FastifyRequest) {
  if (!billingEnforced() || !req.user) return;
  const path = (req.url || "").split("?")[0];
  const read = req.method === "GET" || req.method === "HEAD";
  if (LOCK_OPEN.some((re) => re.test(path)) && (read || /^\/(billing|admin|auth)\//.test(path))) return;
  const id = req.user.id, now = Date.now();
  let seen = lockSeen.get(id);
  if (!seen || seen.until <= now) {
    const u = await prisma.user.findUnique({ where: { id }, select: { plan: true, billingStatus: true, trialEndsAt: true, createdAt: true, role: true, email: true } });
    seen = { locked: !!u && lockedNow(u), until: now + 30_000 };
    lockSeen.set(id, seen);
  }
  if (seen.locked) throw new AppError(TRIAL_ENDED, 402, "billing_trial_ended", { billing: true, locked: true });
}
async function authenticateInner(req: FastifyRequest, _reply: FastifyReply) {
  const internal = req.headers["x-internal-secret"];
  if (typeof internal === "string") {
    if (!internalSecrets().some((s) => safeEqual(internal, s))) throw unauthorized();
    const clerkId = String(req.headers["x-rendrr-clerk-id"] || "");
    if (!clerkId) throw unauthorized();
    req.user = await ensureUser(clerkId);
    req.loginId = clerkId;
    const ai = String(req.headers["x-rendrr-ai"] || "");
    req.ai = ai === "claude" || ai === "chatgpt" ? ai : null;
    req.aiName = String(req.headers["x-rendrr-ai-name"] || "").slice(0, 80) || undefined;
    return;
  }
  const h = req.headers.authorization || "";
  const tok = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!tok) throw unauthorized("Please log in to continue.");
  // Supabase Auth: the web app's session and the AI connector's token. Stored as "sb:<id>".
  if (isSupabaseToken(tok)) {
    const login = await verifySupabaseToken(tok);
    if (!login) throw unauthorized("Your login has expired. Please log in again.");
    const signals = signalsOf(req);
    req.user = await ensureUser(login.loginId, login, signals);
    req.loginId = login.loginId;
    void recordSignals(req.user.id, signals);
    return;
  }
  // Supabase is the only login: a token Supabase did not sign is simply not a login.
  if (!supabaseConfigured()) throw new AppError("Login is not set up on the server yet.", 500, "auth-config");
  throw unauthorized();
}
