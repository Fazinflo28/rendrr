// One account per person. Every request from the web app and the Rendrr app carries the browser's device id and
// fingerprint (x-rendrr-device); the API adds the caller's network (IP). They are kept as salted hashes, never raw.
//
// A new account is refused when:
//   email        another account has the same email in one form (case, +tags, and Gmail's dots do not count)
//   device       this browser's device id was used by another account (local storage and a cookie)
//   fingerprint  this desktop browser's fingerprint was used by another account (phones and tablets look alike from
//                one person to the next, so theirs are only noted, never used to refuse)
//   network      another account was used from this network (IPv4 address, or the IPv6 /64) in the last
//                SIGNUP_IP_DAYS days. Networks in SIGNUP_IP_ALLOW (comma separated) never count.
// Checked twice: before an email sign up creates the login (/auth/signup-check), and when the account itself is made
// (the first request of a new login: Google sign ups only meet this one). An admin can allow a refused email
// (Admin > Account checks); SIGNUP_GUARD=off turns it all off. A friend's referral code is refused, and earns nothing,
// between two accounts that share a device, fingerprint or network.
import { createHash } from "node:crypto";
import { AppError } from "@rendrr/core";
import { prisma } from "@rendrr/db";
import type { FastifyRequest } from "fastify";

export const SIGNUP_IP_DAYS = Number(process.env.SIGNUP_IP_DAYS || 30);
const DAY = 86_400_000;
// Off until the web app sends the device header: SIGNUP_GUARD=on turns it on.
const guardOn = () => (process.env.SIGNUP_GUARD || "").toLowerCase() === "on";
const SALT = () => process.env.SIGNAL_SALT || process.env.INTERNAL_API_SECRET || "rendrr-signals";

export type Signals = { ip: string | null; device: string | null; fp: string | null; mobile: boolean };
export type SignalKind = "device" | "fp" | "fpm" | "ip";

/** The email in one form: lower case, no +tag, and Gmail without dots. */
export function emailKey(email: string): string {
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1) return e;
  let local = e.slice(0, at).replace(/\+.*$/, ""), domain = e.slice(at + 1);
  if (domain === "gmail.com" || domain === "googlemail.com") { local = local.replace(/\./g, ""); domain = "gmail.com"; }
  return `${local}@${domain}`;
}

/** IPv4 as it is; IPv6 by its /64 (a home or phone keeps its /64 while the rest changes). */
export function networkOf(ip: string): string {
  const v = ip.trim().replace(/^::ffff:/i, "");
  if (!v.includes(":")) return v;
  const parts = v.split("::");
  const head = parts[0] ? parts[0].split(":") : [];
  const tail = parts.length > 1 && parts[1] ? parts[1].split(":") : [];
  const full = parts.length > 1 ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail] : head;
  return full.slice(0, 4).map((h) => (h || "0").toLowerCase().replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

const onRailway = () => !!process.env.RAILWAY_ENVIRONMENT_ID;
export function clientIp(req: FastifyRequest): string | null {
  const real = req.headers["x-real-ip"];
  const ip = onRailway() && typeof real === "string" && real ? real : req.ip;
  return ip || null;
}

/** The caller's device id, fingerprint and network. The header: d=<device id>;f=<fingerprint>;m=<1 on a phone>. */
export function signalsOf(req: FastifyRequest): Signals {
  const raw = String(req.headers["x-rendrr-device"] || "").slice(0, 300);
  const part = (k: string) => raw.split(";").map((x) => x.trim()).find((x) => x.startsWith(k + "="))?.slice(k.length + 1) ?? "";
  const device = part("d"), fp = part("f");
  return {
    ip: clientIp(req), device: /^[A-Za-z0-9-]{16,64}$/.test(device) ? device : null,
    fp: /^[a-f0-9]{32,64}$/.test(fp) ? fp : null, mobile: part("m") === "1",
  };
}

const hash = (kind: string, v: string) => createHash("sha256").update(`${SALT()}|${kind}|${v}`).digest("hex").slice(0, 40);
const ipAllowed = (ip: string) => (process.env.SIGNUP_IP_ALLOW || "").split(",").map((x) => x.trim()).filter(Boolean).some((a) => a === ip || networkOf(a) === networkOf(ip));

/** The hashes for a request's signals, by kind. */
export function hashesOf(s: Signals): { kind: SignalKind; hash: string }[] {
  const out: { kind: SignalKind; hash: string }[] = [];
  if (s.device) out.push({ kind: "device", hash: hash("device", s.device) });
  if (s.fp) out.push({ kind: s.mobile ? "fpm" : "fp", hash: hash("fp", s.fp) });
  if (s.ip && !ipAllowed(s.ip)) out.push({ kind: "ip", hash: hash("ip", networkOf(s.ip)) });
  return out;
}

// Each account's signals are written at most every few hours per signal.
const written = new Map<string, number>();
export async function recordSignals(userId: string, s: Signals) {
  const now = Date.now();
  for (const h of hashesOf(s)) {
    const k = `${userId}|${h.kind}|${h.hash}`;
    if (now - (written.get(k) ?? 0) < 3 * 3600_000) continue;
    written.set(k, now);
    if (written.size > 50_000) written.clear();
    await prisma.deviceSignal.upsert({
      where: { kind_hash_userId: { kind: h.kind, hash: h.hash, userId } },
      create: { kind: h.kind, hash: h.hash, userId }, update: { lastAt: new Date() },
    }).catch(() => {});
  }
}

const REASON_TEXT: Record<string, string> = {
  email: "An account with this email already exists on Rendrr. Log in to it instead.",
  device: "This device already has a Rendrr account. Rendrr allows one account per person, so log in to that account instead.",
  fingerprint: "This device already has a Rendrr account. Rendrr allows one account per person, so log in to that account instead.",
  network: "A Rendrr account is already used on this network. Rendrr allows one account per person, so log in to that account instead.",
};

/** Which account a new sign up would share an email, device, fingerprint or network with, if any. */
export async function findMatch(email: string, s: Signals, exceptUserId?: string): Promise<{ reason: string; userId: string } | null> {
  const key = emailKey(email);
  const not = exceptUserId ? { not: exceptUserId } : undefined;
  if (key.includes("@")) {
    const u = await prisma.user.findFirst({ where: { emailKey: key, ...(not ? { id: not } : {}) }, select: { id: true } });
    if (u) return { reason: "email", userId: u.id };
  }
  const order: [SignalKind, string][] = [["device", "device"], ["fp", "fingerprint"], ["ip", "network"]];
  const hashes = hashesOf(s);
  for (const [kind, reason] of order) {
    const h = hashes.find((x) => x.kind === kind);
    if (!h) continue;
    const since = kind === "ip" ? new Date(Date.now() - SIGNUP_IP_DAYS * DAY) : undefined;
    const m = await prisma.deviceSignal.findFirst({ where: { kind, hash: h.hash, ...(since ? { lastAt: { gte: since } } : {}), ...(not ? { userId: not } : {}) }, select: { userId: true } });
    if (m) return { reason, userId: m.userId };
  }
  return null;
}

/** Refuses a new account that matches another one (and notes the attempt), unless an admin allowed its email. */
export async function assertNewAccountAllowed(email: string, s: Signals) {
  if (!guardOn()) return;
  const key = emailKey(email);
  const allowed = key ? await prisma.blockedSignup.findFirst({ where: { emailKey: key, allowedAt: { not: null } }, select: { id: true } }) : null;
  if (allowed) return;
  const m = await findMatch(email, s);
  if (!m) return;
  const recent = await prisma.blockedSignup.findFirst({ where: { emailKey: key, reason: m.reason, createdAt: { gte: new Date(Date.now() - 3600_000) } }, select: { id: true } });
  if (!recent) await prisma.blockedSignup.create({ data: { email: email.trim().slice(0, 200), emailKey: key.slice(0, 200), reason: m.reason, matchedUserId: m.userId } }).catch(() => {});
  throw new AppError(`${REASON_TEXT[m.reason]} If you think this is a mistake, contact Rendrr support.`, 403, "one-account");
}

/** Whether two accounts share a device, fingerprint or network (a referral between them does not count). */
export async function shareSignals(a: string, b: string): Promise<boolean> {
  const mine = await prisma.deviceSignal.findMany({ where: { userId: a, kind: { in: ["device", "fp", "ip"] } }, select: { kind: true, hash: true } });
  if (!mine.length) return false;
  const n = await prisma.deviceSignal.count({ where: { userId: b, OR: mine.map((m) => ({ kind: m.kind, hash: m.hash })) } });
  return n > 0;
}

// ---------------- admin ----------------

export async function blockedSignups() {
  const rows = await prisma.blockedSignup.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
  const ids = [...new Set(rows.map((r) => r.matchedUserId).filter(Boolean))] as string[];
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } });
  const byId = new Map(users.map((u) => [u.id, u]));
  const [today, week] = await Promise.all([
    prisma.blockedSignup.count({ where: { createdAt: { gte: new Date(Date.now() - DAY) } } }),
    prisma.blockedSignup.count({ where: { createdAt: { gte: new Date(Date.now() - 7 * DAY) } } }),
  ]);
  return {
    on: guardOn(), ipDays: SIGNUP_IP_DAYS, counts: { today, week },
    rows: rows.map((r) => ({ id: r.id, email: r.email, reason: r.reason, createdAt: r.createdAt.getTime(), allowedAt: r.allowedAt?.getTime() ?? null, matched: r.matchedUserId ? byId.get(r.matchedUserId) ?? { id: r.matchedUserId, name: "", email: "" } : null })),
  };
}

export async function allowBlockedSignup(adminId: string, id: string) {
  const r = await prisma.blockedSignup.findUnique({ where: { id } });
  if (!r) throw new AppError("That attempt is gone.", 404);
  await prisma.blockedSignup.updateMany({ where: { emailKey: r.emailKey, allowedAt: null }, data: { allowedAt: new Date(), allowedBy: adminId } });
  await prisma.adminAction.create({ data: { adminId, targetId: r.matchedUserId, action: "signup.allow", meta: { email: r.email, reason: r.reason } } });
  return { ok: true };
}
