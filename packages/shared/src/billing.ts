// Plans, prices, what each plan includes, pay-as-you-go rates, and what things cost Rendrr. Pure: the API, the worker
// and the web app all read the same numbers. Money is in cents (what users pay) or dollars (what Rendrr pays).
//
// Plans:
//   trial    Free: 7 days of everything, no card. Unlimited editing and renders on the user's own computer (the Rendrr
//            app), footage from their computer free, and 25 cloud minutes (renders on Rendrr's cloud, and footage from
//            Google Drive or other cloud storage at half). After the 7 days the account locks until a plan is started
//            (only while billing is enforced: billingEnforced() in @rendrr/core).
//   starter  $5 a month. An allowance, then pay as you go up to the user's spending limit.
//   comp     Granted by an admin (Rendrr's own accounts, partners): no limits, no charge.
//
// Units:
//   export minutes   minutes of finished video exported (render_final), by the second. 4K and heavy effects count 2x.
//   preview minutes  minutes of preview rendered (free on Starter, limited in the trial).
//   footage minutes  minutes of footage uploaded and processed (transcribed and measured), once per video.
//   storage          GB kept (originals, previews, finals, graphics), measured once a day.

export type PlanId = "trial" | "starter" | "comp";
export type BillingStatus = "trialing" | "active" | "past_due" | "canceled" | "expired";
export type Metric = "export" | "preview" | "footage" | "storage" | "cloud";

/** cloudMinutes: the Free plan's one pool for everything made on Rendrr's cloud (its export, preview and footage
 *  numbers say the most each could use alone from that pool). */
export type Allowance = { exportMinutes: number; previewMinutes: number | null; footageMinutes: number; storageGB: number; cloudMinutes?: number };

/** The Free plan (plan id "trial"): 7 days, 25 cloud minutes, 5 GB; footage from cloud storage counts half. */
export const FREE_CLOUD_MINUTES = 25;
export const CLOUD_FOOTAGE_RATE = 0.5;

export const PLAN_INFO: Record<PlanId, { name: string; priceCents: number; allowance: Allowance | null; payAsYouGo: boolean; fourK: boolean; blurb: string }> = {
  trial: {
    name: "Free", priceCents: 0, payAsYouGo: false, fourK: true,
    allowance: { exportMinutes: FREE_CLOUD_MINUTES, previewMinutes: FREE_CLOUD_MINUTES, footageMinutes: FREE_CLOUD_MINUTES / CLOUD_FOOTAGE_RATE, storageGB: 5, cloudMinutes: FREE_CLOUD_MINUTES },
    blurb: "7 days of everything, free. Unlimited on your own computer, plus 25 cloud minutes.",
  },
  starter: {
    name: "Editor Pro", priceCents: 500, payAsYouGo: true, fourK: true,
    allowance: { exportMinutes: 25, previewMinutes: null, footageMinutes: 60, storageGB: 10 },
    blurb: "$5 a month. 25 export minutes, 1 hour of footage and 10 GB, then pay as you go.",
  },
  comp: { name: "Complimentary", priceCents: 0, payAsYouGo: false, fourK: true, allowance: null, blurb: "No limits." },
};

export const TRIAL_DAYS = 7;
/** A fresh account's spending limit for pay as you go (cents). */
export const DEFAULT_SPEND_LIMIT_CENTS = 2000;
/** A last render may run this many minutes past an allowance that has room left (so a 10.5-minute video is not refused for 30 seconds). */
export const ALLOWANCE_GRACE_MINUTES = 1;

/** Pay-as-you-go prices once the allowance is used (cents). */
export const PAYG = {
  exportMinuteCents: 10, // $0.10 a minute; 4K and heavy effects count 2 minutes
  footageHourCents: 100, // $1.00 an hour of footage processed
  storageGbMonthCents: 10, // $0.10 a GB a month over the allowance, by the day
} as const;

/** What counts double: a 4K export, and renders with heavy effects (subject mask, stabilizing, optical-flow slow motion, morph cut, tracking). */
export const MULTIPLIER = { fourK: 2, heavy: 2 } as const;
export function exportMultiplier(o: { fourK?: boolean; heavy?: boolean }): number {
  return o.fourK || o.heavy ? Math.max(o.fourK ? MULTIPLIER.fourK : 1, o.heavy ? MULTIPLIER.heavy : 1) : 1;
}

/**
 * What things cost Rendrr (US dollars). Railway bills CPU and memory by the minute of actual use, buckets by the GB
 * stored (downloads free), and data sent out of a service by the GB; AssemblyAI bills audio by the second.
 * Sources: docs.railway.com (pricing, storage buckets billing), assemblyai.com/pricing (Universal-2).
 */
export const COST_RATES = {
  cpuPerVcpuSecond: 20 / (30 * 24 * 3600), // $20 a vCPU-month
  memPerGbSecond: 10 / (30 * 24 * 3600), // $10 a GB-month of memory
  transcribePerSecond: 0.15 / 3600, // $0.15 an hour of audio (Universal-2)
  egressPerGB: 0.05, // data sent out of a Railway service (Drive saves); bucket downloads are free
  storagePerGBMonth: 0.015, // Railway bucket
  cardPercent: 0.029, // Stripe: 2.9% + 30 cents a charge
  cardFixedCents: 30,
} as const;
export type CostRates = typeof COST_RATES;

const GB = 1024 ** 3;
export const bytesToGB = (b: number | bigint) => Number(b) / GB;

/** One job's cost in dollars from what was measured. */
export function jobCost(m: { cpuSeconds: number; memGbSeconds: number; transcribeSeconds?: number; egressBytes?: number }, r: CostRates = COST_RATES) {
  const costCompute = m.cpuSeconds * r.cpuPerVcpuSecond;
  const costMemory = m.memGbSeconds * r.memPerGbSecond;
  const costTranscribe = (m.transcribeSeconds ?? 0) * r.transcribePerSecond;
  const costEgress = bytesToGB(m.egressBytes ?? 0) * r.egressPerGB;
  return { costCompute, costMemory, costTranscribe, costEgress, costTotal: costCompute + costMemory + costTranscribe + costEgress };
}

/** Storage cost for some GB kept some days (dollars). */
export const storageCost = (gbDays: number, r: CostRates = COST_RATES) => (gbDays / 30) * r.storagePerGBMonth;
/** The card fee on one charge (cents). */
export const cardFeeCents = (amountCents: number, r: CostRates = COST_RATES) => (amountCents > 0 ? Math.round(amountCents * r.cardPercent + r.cardFixedCents) : 0);

// ---------------- a period's bill ----------------

/** What a user used in a period: billable minutes per metric, and storage as GB per day (one value a day so far). */
export type PeriodUsage = {
  exportMinutes: number; previewMinutes: number; footageMinutes: number; storageGbByDay: number[]; storageGBNow: number;
  /** Made on Rendrr's cloud only (the Free plan's pool): cloud renders' counted minutes, and footage from cloud
   *  storage. Renders on the user's computer and footage from it are not in these. */
  cloudRenderMinutes?: number; cloudFootageMinutes?: number;
};

/** The Free plan's cloud minutes used: cloud renders, plus cloud-storage footage at half. Older callers without the
 *  split count everything (the safe side). */
export function cloudMinutesUsed(u: PeriodUsage): number {
  const renders = u.cloudRenderMinutes ?? u.exportMinutes + u.previewMinutes;
  const footage = u.cloudFootageMinutes ?? u.footageMinutes;
  return round2(renders + footage * CLOUD_FOOTAGE_RATE);
}
export type BillLine = { metric: Metric; label: string; quantity: number; unit: string; unitCents: number; amountCents: number };
export type Meter = { metric: Metric; label: string; used: number; included: number | null; unit: string; left: number | null; over: number };

export type Statement = {
  plan: PlanId;
  baseCents: number;
  meters: Meter[];
  lines: BillLine[];
  usageCents: number;
  totalCents: number;
  /** Bonus minutes granted by an admin that this period's usage drew on. */
  bonusUsed: { exportMinutes: number; footageMinutes: number };
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A period's bill: the plan's price, how much of each allowance is used, and the pay-as-you-go lines for what went
 * past it (Starter only; the trial and comp never charge). Bonus minutes count before pay as you go.
 */
export function statement(plan: PlanId, u: PeriodUsage, bonus: { exportMinutes?: number; footageMinutes?: number } = {}): Statement {
  const info = PLAN_INFO[plan];
  const a = info.allowance;
  const be = Math.max(0, bonus.exportMinutes ?? 0), bf = Math.max(0, bonus.footageMinutes ?? 0);
  const inc = (n: number | null | undefined, extra = 0) => (n == null ? null : n + extra);
  const exportInc = a ? inc(a.exportMinutes, be) : null;
  const footageInc = a ? inc(a.footageMinutes, bf) : null;
  const previewInc = a ? a.previewMinutes : null;
  const storageInc = a ? a.storageGB : null;
  const meter = (metric: Metric, label: string, used: number, included: number | null, unit: string): Meter => ({
    metric, label, used: round2(used), included, unit,
    left: included == null ? null : round2(Math.max(0, included - used)),
    over: included == null ? 0 : round2(Math.max(0, used - included)),
  });
  // Free: one pool of cloud minutes (renders on Rendrr's cloud, cloud-storage footage at half) and storage.
  const cloudInc = plan === "trial" && a && a.cloudMinutes != null ? a.cloudMinutes + be : null;
  const meters = cloudInc != null ? [
    meter("cloud", "Cloud minutes", cloudMinutesUsed(u), cloudInc, "min"),
    meter("storage", "Storage", u.storageGBNow, storageInc, "GB"),
  ] : [
    meter("export", "Export minutes", u.exportMinutes, exportInc, "min"),
    meter("footage", "Footage minutes", u.footageMinutes, footageInc, "min"),
    meter("preview", "Preview minutes", u.previewMinutes, previewInc, "min"),
    meter("storage", "Storage", u.storageGBNow, storageInc, "GB"),
  ];
  const lines: BillLine[] = [];
  if (plan === "starter" && a) {
    const exOver = Math.max(0, u.exportMinutes - a.exportMinutes - be);
    if (exOver > 0) lines.push({ metric: "export", label: "Extra export minutes", quantity: round2(exOver), unit: "min", unitCents: PAYG.exportMinuteCents, amountCents: Math.round(exOver * PAYG.exportMinuteCents) });
    const ftOver = Math.max(0, u.footageMinutes - a.footageMinutes - bf);
    if (ftOver > 0) lines.push({ metric: "footage", label: "Extra footage", quantity: round2(ftOver), unit: "min", unitCents: PAYG.footageHourCents / 60, amountCents: Math.round((ftOver / 60) * PAYG.footageHourCents) });
    // Storage past the allowance, day by day: each GB-day over costs a 30th of the monthly price.
    const overGbDays = u.storageGbByDay.reduce((s, gb) => s + Math.max(0, gb - a.storageGB), 0);
    if (overGbDays > 0) lines.push({ metric: "storage", label: "Extra storage", quantity: round2(overGbDays), unit: "GB-day", unitCents: PAYG.storageGbMonthCents / 30, amountCents: Math.round((overGbDays / 30) * PAYG.storageGbMonthCents) });
  }
  const usageCents = lines.reduce((s, l) => s + l.amountCents, 0);
  return {
    plan, baseCents: info.priceCents, meters, lines, usageCents, totalCents: info.priceCents + usageCents,
    bonusUsed: { exportMinutes: round2(Math.min(be, Math.max(0, u.exportMinutes - (a?.exportMinutes ?? 0)))), footageMinutes: round2(Math.min(bf, Math.max(0, u.footageMinutes - (a?.footageMinutes ?? 0)))) },
  };
}

// ---------------- may this happen? ----------------

export type Account = {
  plan: PlanId;
  status: BillingStatus;
  trialEndsAt: Date | string;
  spendLimitCents: number;
  /** A card is on file (a Stripe subscription that pays). */
  canPay: boolean;
  bonusExportMinutes?: number;
  bonusFootageMinutes?: number;
};
/** on: where a render will be made ("mac": the user's own computer, free on Free; unknown counts as the cloud).
 *  cloud: footage from Google Drive or other cloud storage (counts on Free; from the user's computer it is free). */
export type Ask = { metric: "export" | "preview" | "footage"; minutes: number; fourK?: boolean; heavy?: boolean; storageGBAfter?: number; on?: "mac" | "cloud"; cloud?: boolean };
export type Verdict = { ok: true; payAsYouGo?: boolean } | { ok: false; code: string; message: string };

const URL_HINT = "Open Usage & billing in Rendrr (app.rendrr.live/usage)";
/** What a locked account hears (the web app, the Rendrr app and the AI), anywhere it tries to do something. */
export const TRIAL_ENDED = `Your 7-day free plan has ended, so your Rendrr account is locked. Your edits and videos are kept. Start the $5 Editor Pro plan to keep going: ${URL_HINT}.`;

/** The Free plan's 7 days are over (the account locks while billing is enforced). */
export function trialOver(acct: Pick<Account, "plan" | "status" | "trialEndsAt">, now = new Date()): boolean {
  return acct.plan === "trial" && (acct.status === "expired" || new Date(acct.trialEndsAt).getTime() <= now.getTime());
}

/**
 * When an account's 7 free days end. Accounts made before the free plan went live get their 7 days from that day
 * (freshStart), so nobody already using Rendrr is locked the moment it starts.
 */
export function trialEndOf(u: { trialEndsAt: Date | string; createdAt: Date | string }, freshStart?: Date | string | null): Date {
  const end = new Date(u.trialEndsAt);
  if (!freshStart) return end;
  const start = new Date(freshStart);
  if (Number.isNaN(start.getTime()) || new Date(u.createdAt).getTime() >= start.getTime()) return end;
  const fresh = new Date(start.getTime() + TRIAL_DAYS * 86_400_000);
  return fresh.getTime() > end.getTime() ? fresh : end;
}

/**
 * May the user do this (export, preview, or add footage) now? The answer the API gives the web app and the AI: a
 * clear sentence saying what ran out and what to do. `u` is the period's usage so far.
 */
export function mayUse(acct: Account, u: PeriodUsage, ask: Ask, now = new Date()): Verdict {
  const plan = acct.plan;
  if (plan === "comp") return { ok: true };
  const minutes = Math.max(0, ask.minutes) * (ask.metric === "export" ? exportMultiplier(ask) : 1);
  if (plan === "trial") {
    if (trialOver(acct, now)) return { ok: false, code: "trial_ended", message: TRIAL_ENDED };
    const a = PLAN_INFO.trial.allowance!;
    if (ask.metric === "footage") {
      if ((ask.storageGBAfter ?? u.storageGBNow) > a.storageGB) return { ok: false, code: "trial_storage", message: `Your free plan's ${a.storageGB} GB of storage is full. Delete videos you no longer need, or start the $5 Editor Pro plan: ${URL_HINT}.` };
      if (!ask.cloud) return { ok: true }; // footage from the user's computer: free
    } else if (ask.on === "mac") return { ok: true }; // made on the user's own computer: free
    const need = ask.metric === "footage" ? minutes * CLOUD_FOOTAGE_RATE : minutes;
    const included = (a.cloudMinutes ?? FREE_CLOUD_MINUTES) + (acct.bonusExportMinutes ?? 0);
    const used = cloudMinutesUsed(u);
    if (used >= included || used + need > included + ALLOWANCE_GRACE_MINUTES) {
      const what = ask.metric === "footage" ? "Footage from cloud storage" : "A render on Rendrr's cloud";
      return { ok: false, code: "trial_limit", message: `${what} needs ${round2(need)} cloud minutes and your free plan has ${round2(Math.max(0, included - used))} left. Keep the Rendrr app open on your Mac or PC to render there for free, or start the $5 Editor Pro plan: ${URL_HINT}.` };
    }
    return { ok: true };
  }
  // Starter
  if (acct.status === "past_due") return { ok: false, code: "past_due", message: `Your last payment did not go through. Update your card to keep exporting: ${URL_HINT}.` };
  if (acct.status !== "active") return { ok: false, code: "no_plan", message: `Your Editor Pro plan is not active. Start it again to keep exporting: ${URL_HINT}.` };
  if (ask.metric === "preview") return { ok: true };
  const a = PLAN_INFO.starter.allowance!;
  const s = statement("starter", u, { exportMinutes: acct.bonusExportMinutes, footageMinutes: acct.bonusFootageMinutes });
  const included = ask.metric === "export" ? a.exportMinutes + (acct.bonusExportMinutes ?? 0) : a.footageMinutes + (acct.bonusFootageMinutes ?? 0);
  const used = ask.metric === "export" ? u.exportMinutes : u.footageMinutes;
  const overAfter = Math.max(0, used + minutes - included) - Math.max(0, used - included);
  if (overAfter <= 0) return { ok: true };
  if (!acct.canPay) return { ok: false, code: "no_card", message: `Your plan's ${ask.metric === "export" ? "export" : "footage"} minutes are used up. Add a card to keep going (pay as you go): ${URL_HINT}.` };
  const addCents = ask.metric === "export" ? overAfter * PAYG.exportMinuteCents : (overAfter / 60) * PAYG.footageHourCents;
  if (s.usageCents + addCents > acct.spendLimitCents) {
    return { ok: false, code: "spend_limit", message: `This would pass your $${(acct.spendLimitCents / 100).toFixed(2)} spending limit for pay as you go (used so far: $${(s.usageCents / 100).toFixed(2)}). Raise the limit to keep going: ${URL_HINT}.` };
  }
  return { ok: true, payAsYouGo: true };
}

/** The billing period's days (1-based) between two dates, at least 1. */
export const periodDays = (start: Date | string, end: Date | string) => Math.max(1, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 86_400_000));
export const fmtCents = (c: number) => `$${(c / 100).toFixed(2)}`;

/**
 * A render with heavy effects (counts double): a subject mask, stabilizing, a morph cut, or optical-flow slow motion.
 * Read from the render plan the worker made.
 */
/**
 * Rendrr's cloud speed by plan (a render on the user's own computer goes as fast as it can): Free and Editor 1x,
 * Agency 2x, Studio 4x (comp: granted accounts, as Studio). A plan not listed goes at 1x.
 */
export const CLOUD_SPEED: Record<string, number> = { trial: 1, free: 1, starter: 1, editor: 1, agency: 2, studio: 4, comp: 4 };
export const cloudSpeed = (plan: unknown): number => CLOUD_SPEED[String(plan ?? "")] ?? 1;
/** Its place in the cloud's line (BullMQ: lower goes first): the faster the plan, the sooner it starts. */
export const cloudPriority = (plan: unknown): number => { const x = cloudSpeed(plan); return x >= 4 ? 1 : x >= 2 ? 2 : 3; };
/** CPU threads one cloud render gets: `base` per 1x (CLOUD_BASE_THREADS on the worker), never more than the server has. */
export const cloudThreads = (plan: unknown, cpus: number, base = 4): number => Math.max(1, Math.min(cpus, Math.round(base * cloudSpeed(plan))));

export function isHeavyPlan(plan: unknown): boolean {
  if (!plan || typeof plan !== "object") return false;
  const p = plan as { mattes?: object; stabilize?: object; stabilized?: object; transitions?: { type?: string }[] };
  const some = (o?: object) => !!o && Object.keys(o).length > 0;
  if (some(p.mattes) || some(p.stabilize) || some(p.stabilized)) return true;
  if ((p.transitions ?? []).some((t) => t?.type === "morph")) return true;
  return JSON.stringify(plan).includes('"interp":"flow"');
}
/** A 4K render, from its quality label ("4K", "4K HEVC HDR best"). */
export const isFourKQuality = (quality?: string | null) => /\b4K\b/i.test(quality || "");
