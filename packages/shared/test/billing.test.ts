// Plans, allowances, pay-as-you-go lines and the "may this happen" answer the API gives the web app and the AI.
import { describe, expect, it } from "vitest";
import { cardFeeCents, cloudMinutesUsed, exportMultiplier, jobCost, mayUse, PLAN_INFO, statement, storageCost, trialEndOf, trialOver, type Account, type PeriodUsage } from "../src/billing";

const none: PeriodUsage = { exportMinutes: 0, previewMinutes: 0, footageMinutes: 0, storageGbByDay: [], storageGBNow: 0 };
const day = 86_400_000;
const trial = (over: Partial<Account> = {}): Account => ({ plan: "trial", status: "trialing", trialEndsAt: new Date(Date.now() + 3 * day), spendLimitCents: 2000, canPay: false, ...over });
const starter = (over: Partial<Account> = {}): Account => ({ plan: "starter", status: "active", trialEndsAt: new Date(0), spendLimitCents: 2000, canPay: true, ...over });

describe("plans", () => {
  it("the trial and Starter allowances are the numbers on the pricing page", () => {
    expect(PLAN_INFO.trial.allowance).toMatchObject({ cloudMinutes: 25, storageGB: 5 });
    expect(PLAN_INFO.trial.name).toBe("Free");
    expect(PLAN_INFO.starter.allowance).toEqual({ exportMinutes: 25, previewMinutes: null, footageMinutes: 60, storageGB: 10 });
    expect(PLAN_INFO.starter.priceCents).toBe(500);
  });
  it("4K and heavy effects count double, not four times", () => {
    expect(exportMultiplier({})).toBe(1);
    expect(exportMultiplier({ fourK: true })).toBe(2);
    expect(exportMultiplier({ heavy: true })).toBe(2);
    expect(exportMultiplier({ fourK: true, heavy: true })).toBe(2);
  });
});

describe("statement", () => {
  it("inside the allowance: just the $5", () => {
    const s = statement("starter", { ...none, exportMinutes: 20, footageMinutes: 50, storageGbByDay: [4, 6], storageGBNow: 6 });
    expect(s.totalCents).toBe(500);
    expect(s.lines).toEqual([]);
    expect(s.meters.find((m) => m.metric === "export")).toMatchObject({ used: 20, included: 25, left: 5, over: 0 });
  });
  it("the 50-short-videos month from the plan: 75 export minutes, 2.5 hours of footage, 30 GB", () => {
    const s = statement("starter", { ...none, exportMinutes: 75, footageMinutes: 150, storageGbByDay: Array(30).fill(30), storageGBNow: 30 });
    expect(s.lines.map((l) => [l.metric, l.quantity, l.amountCents])).toEqual([["export", 50, 500], ["footage", 90, 150], ["storage", 600, 200]]);
    expect(s.totalCents).toBe(1350);
  });
  it("bonus minutes count before pay as you go", () => {
    const s = statement("starter", { ...none, exportMinutes: 30 }, { exportMinutes: 10 });
    expect(s.lines).toEqual([]);
    expect(s.bonusUsed.exportMinutes).toBe(5);
  });
  it("the trial and comp never charge", () => {
    expect(statement("trial", { ...none, exportMinutes: 99 }).totalCents).toBe(0);
    expect(statement("comp", { ...none, exportMinutes: 999 }).totalCents).toBe(0);
    expect(statement("comp", none).meters.every((m) => m.included === null)).toBe(true);
  });
});

describe("mayUse", () => {
  it("free: 25 cloud minutes for cloud renders (with a minute of grace for the last one), then a plan", () => {
    const cloud = (m: number): PeriodUsage => ({ ...none, cloudRenderMinutes: m, cloudFootageMinutes: 0 });
    expect(mayUse(trial(), cloud(24), { metric: "export", minutes: 1.8 }).ok).toBe(true);
    const no = mayUse(trial(), cloud(24), { metric: "export", minutes: 3 });
    expect(no).toMatchObject({ ok: false, code: "trial_limit" });
    expect((no as { message: string }).message).toMatch(/needs 3 cloud minutes and your free plan has 1 left\. Keep the Rendrr app open/);
    expect(mayUse(trial(), cloud(25), { metric: "preview", minutes: 0.2 }).ok).toBe(false);
    // Previews and exports share the one pool.
    expect(mayUse(trial(), { ...none, cloudRenderMinutes: 20, cloudFootageMinutes: 0 }, { metric: "preview", minutes: 6.5 }).ok).toBe(false);
  });
  it("free: on the user's own computer, and footage from it, unlimited; cloud footage counts half; 4K allowed", () => {
    const full: PeriodUsage = { ...none, cloudRenderMinutes: 25, cloudFootageMinutes: 0, exportMinutes: 300, previewMinutes: 900 };
    expect(mayUse(trial(), full, { metric: "export", minutes: 60, on: "mac" }).ok).toBe(true);
    expect(mayUse(trial(), full, { metric: "preview", minutes: 60, on: "mac" }).ok).toBe(true);
    expect(mayUse(trial(), full, { metric: "footage", minutes: 120 }).ok).toBe(true); // from the computer
    expect(mayUse(trial(), full, { metric: "footage", minutes: 1, cloud: true }).ok).toBe(false);
    expect(mayUse(trial(), { ...none, cloudRenderMinutes: 0, cloudFootageMinutes: 0 }, { metric: "footage", minutes: 50, cloud: true }).ok).toBe(true);
    expect(mayUse(trial(), { ...none, cloudRenderMinutes: 0, cloudFootageMinutes: 0 }, { metric: "footage", minutes: 54, cloud: true }).ok).toBe(false);
    expect(cloudMinutesUsed({ ...none, cloudRenderMinutes: 10, cloudFootageMinutes: 20 })).toBe(20);
    expect(mayUse(trial(), none, { metric: "export", minutes: 1, fourK: true }).ok).toBe(true);
    expect(statement("trial", { ...none, cloudRenderMinutes: 10, cloudFootageMinutes: 20 }).meters.map((m) => [m.metric, m.used, m.included])).toEqual([["cloud", 20, 25], ["storage", 0, 5]]);
  });
  it("free: storage 5 GB, and after 7 days everything stops (the account locks)", () => {
    expect(mayUse(trial(), { ...none, storageGBNow: 4.8 }, { metric: "footage", minutes: 2, storageGBAfter: 5.3 })).toMatchObject({ ok: false, code: "trial_storage" });
    const ended = trial({ trialEndsAt: new Date(Date.now() - 1000) });
    expect(mayUse(ended, none, { metric: "export", minutes: 1, on: "mac" })).toMatchObject({ ok: false, code: "trial_ended" });
    expect(mayUse(ended, none, { metric: "footage", minutes: 1 })).toMatchObject({ ok: false, code: "trial_ended" });
    expect(trialOver(ended)).toBe(true);
    expect(trialOver(trial())).toBe(false);
    expect(trialOver(starter())).toBe(false);
  });
  it("free: accounts made before the free plan went live get 7 days from that day", () => {
    const live = new Date("2026-12-01T00:00:00+05:30");
    const old = { createdAt: new Date("2026-11-10T00:00:00Z"), trialEndsAt: new Date("2026-11-17T00:00:00Z") };
    expect(trialEndOf(old, live).toISOString()).toBe(new Date(live.getTime() + 7 * day).toISOString());
    const fresh = { createdAt: new Date("2026-12-03T00:00:00Z"), trialEndsAt: new Date("2026-12-10T00:00:00Z") };
    expect(trialEndOf(fresh, live).toISOString()).toBe("2026-12-10T00:00:00.000Z");
    expect(trialEndOf(old, null).toISOString()).toBe("2026-11-17T00:00:00.000Z");
    // A longer trial an admin gave is kept.
    expect(trialEndOf({ ...old, trialEndsAt: new Date("2027-01-01T00:00:00Z") }, live).toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
  it("starter: inside the allowance always; past it pay as you go with a card, up to the spending limit", () => {
    expect(mayUse(starter({ canPay: false }), { ...none, exportMinutes: 10 }, { metric: "export", minutes: 10 })).toEqual({ ok: true });
    expect(mayUse(starter({ canPay: false }), { ...none, exportMinutes: 24 }, { metric: "export", minutes: 3 })).toMatchObject({ ok: false, code: "no_card" });
    expect(mayUse(starter(), { ...none, exportMinutes: 24 }, { metric: "export", minutes: 3 })).toEqual({ ok: true, payAsYouGo: true });
    // $20 limit: 25 included + 200 extra minutes = $20 exactly; one more 4K minute (2 billable) passes it.
    expect(mayUse(starter(), { ...none, exportMinutes: 225 }, { metric: "export", minutes: 1, fourK: true })).toMatchObject({ ok: false, code: "spend_limit" });
    expect(mayUse(starter({ spendLimitCents: 0 }), { ...none, exportMinutes: 25 }, { metric: "export", minutes: 1 })).toMatchObject({ ok: false, code: "spend_limit" });
  });
  it("starter: previews are free; a failed payment or a cancelled plan stops exports", () => {
    expect(mayUse(starter(), { ...none, previewMinutes: 9999 }, { metric: "preview", minutes: 30 }).ok).toBe(true);
    expect(mayUse(starter({ status: "past_due" }), none, { metric: "export", minutes: 1 })).toMatchObject({ ok: false, code: "past_due" });
    expect(mayUse(starter({ status: "canceled" }), none, { metric: "export", minutes: 1 })).toMatchObject({ ok: false, code: "no_plan" });
  });
  it("comp: anything", () => {
    expect(mayUse({ ...starter(), plan: "comp", status: "active" }, { ...none, exportMinutes: 1e6 }, { metric: "export", minutes: 600, fourK: true }).ok).toBe(true);
  });
});

describe("costs", () => {
  it("a job's dollars from what was measured, at Railway and AssemblyAI rates", () => {
    // A 20-minute 1080p final: 209 s at about 6 vCPU and 3 GB.
    const c = jobCost({ cpuSeconds: 209 * 6, memGbSeconds: 209 * 3 });
    expect(c.costTotal).toBeCloseTo(0.0121, 3);
    // An hour transcribed: $0.15. 1 GB sent to Drive: $0.05.
    expect(jobCost({ cpuSeconds: 0, memGbSeconds: 0, transcribeSeconds: 3600 }).costTranscribe).toBeCloseTo(0.15, 5);
    expect(jobCost({ cpuSeconds: 0, memGbSeconds: 0, egressBytes: 1024 ** 3 }).costEgress).toBeCloseTo(0.05, 5);
  });
  it("storage by GB-days, card fee per charge", () => {
    expect(storageCost(300)).toBeCloseTo(0.15, 5); // 10 GB for 30 days
    expect(cardFeeCents(500)).toBe(45);
    expect(cardFeeCents(0)).toBe(0);
  });
});
