// The template marketplace: a free template goes into the user's library in one tap, a paid one answers
// "Premium templates open soon" (402) until a payment provider is connected, a creator sets any price on their own
// template and sees what it earns (85% share, $50 payout minimum). Needs a database and Redis.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

process.env.INTERNAL_API_SECRET ||= "test-internal-secret";
process.env.LOG_LEVEL = process.env.TEST_LOG || "silent";
delete process.env.MARKETPLACE_PAYMENTS;
const ready = !!process.env.DATABASE_URL && !!process.env.REDIS_URL;
const run = Math.random().toString(36).slice(2, 8);

describe("template marketplace", { skip: !ready && "needs a database and Redis" }, async () => {
  const { prisma } = await import("@rendrr/db");
  const { redis } = await import("@rendrr/core");
  const { buildServer } = await import("../src/server");
  const { resolveReference } = await import("../src/services/projects");
  const { DEFAULT_STYLE_ID, creatorCut, rendrrCut, fmtPrice } = await import("@rendrr/shared");
  let app: Awaited<ReturnType<typeof buildServer>>;
  let maker = "", buyer = "", free = "", paid = "";
  const as = (clerk: string) => ({ "x-internal-secret": process.env.INTERNAL_API_SECRET!, "x-rendrr-clerk-id": clerk });
  const makerH = as(`mk_${run}`), buyerH = as(`by_${run}`);

  before(async () => {
    app = await buildServer();
    maker = (await prisma.user.create({ data: { clerkId: `mk_${run}`, email: `mk-${run}@test.rendrr.dev`, name: "Maya" } })).id;
    buyer = (await prisma.user.create({ data: { clerkId: `by_${run}`, email: `by-${run}@test.rendrr.dev`, name: "Ben" } })).id;
    const mk = (title: string, priceCents: number) => prisma.galleryItem.create({ data: { userId: maker, author: "Maya", title, styleId: DEFAULT_STYLE_ID, ori: "9:16", platforms: [], priceCents } });
    free = (await mk(`Free ${run}`, 0)).id;
    paid = (await mk(`Paid ${run}`, 1200)).id;
  });
  after(async () => {
    await prisma.galleryItem.deleteMany({ where: { userId: maker } });
    await prisma.user.deleteMany({ where: { id: { in: [maker, buyer] } } });
    await app.close(); await redis().quit().catch(() => {});
  });

  it("splits a price 85/15 and shows it", () => {
    assert.equal(creatorCut(1000), 850);
    assert.equal(rendrrCut(1000), 150);
    assert.equal(creatorCut(999) + rendrrCut(999), 999);
    assert.equal(fmtPrice(0), "Free");
    assert.equal(fmtPrice(1200), "$12");
    assert.equal(fmtPrice(1250), "$12.50");
  });

  it("puts a free template in the library in one tap, once", async () => {
    const r = await app.inject({ method: "POST", url: `/gallery/${free}/get`, headers: buyerH });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().saved, true);
    assert.equal(r.json().item.saved, true);
    assert.equal(r.json().item.gets, 1);
    const again = await app.inject({ method: "POST", url: `/gallery/${free}/get`, headers: buyerH });
    assert.equal(again.json().already, true);
    assert.equal((await prisma.galleryItem.findUniqueOrThrow({ where: { id: free } })).gets, 1);
    const lib = await app.inject({ method: "GET", url: "/me/templates", headers: buyerH });
    assert.deepEqual(lib.json().map((t: { id: string }) => t.id), [free]);
  });

  it("answers premium-soon for a paid template and charges or saves nothing", async () => {
    const r = await app.inject({ method: "POST", url: `/gallery/${paid}/get`, headers: buyerH });
    assert.equal(r.statusCode, 402, r.body);
    assert.match(r.body, /premium-soon|open soon/i);
    assert.equal(await prisma.templateSave.count({ where: { userId: buyer, galleryItemId: paid } }), 0);
    await assert.rejects(resolveReference(buyer, { kind: "recipe", id: paid }), /open soon/);
    // The creator uses their own paid template freely, and a free one works for anyone.
    assert.equal((await resolveReference(maker, { kind: "recipe", id: paid })).id, paid);
    assert.equal((await resolveReference(buyer, { kind: "recipe", id: free })).id, free);
  });

  it("shows price, gets and library saves on Explore", async () => {
    const r = await app.inject({ method: "GET", url: "/gallery", headers: buyerH });
    assert.equal(r.statusCode, 200, r.body);
    const f = r.json().find((g: { id: string }) => g.id === free), p = r.json().find((g: { id: string }) => g.id === paid);
    assert.equal(f.saved, true); assert.equal(f.priceCents, 0);
    assert.equal(p.saved, false); assert.equal(p.priceCents, 1200);
  });

  it("lets only the creator set any price", async () => {
    const mine = await app.inject({ method: "PATCH", url: `/gallery/${paid}/price`, headers: makerH, payload: { priceCents: 4999 } });
    assert.equal(mine.statusCode, 200, mine.body);
    assert.equal(mine.json().priceCents, 4999);
    const theirs = await app.inject({ method: "PATCH", url: `/gallery/${paid}/price`, headers: buyerH, payload: { priceCents: 1 } });
    assert.equal(theirs.statusCode, 404);
    const silly = await app.inject({ method: "PATCH", url: `/gallery/${paid}/price`, headers: makerH, payload: { priceCents: 2_000_000 } });
    assert.equal(silly.statusCode, 400);
  });

  it("shows the creator their earnings with payments off", async () => {
    const r = await app.inject({ method: "GET", url: "/me/earnings", headers: makerH });
    assert.equal(r.statusCode, 200, r.body);
    const e = r.json();
    assert.equal(e.paymentsOn, false);
    assert.equal(e.creatorShare, 0.85);
    assert.equal(e.payoutMinCents, 5000);
    assert.equal(e.balanceCents, 0);
    assert.equal(e.gets, 1);
    assert.equal(e.templates.find((t: { id: string }) => t.id === paid).youGetCents, creatorCut(4999));
  });

  it("takes a free template back out of the library", async () => {
    const r = await app.inject({ method: "DELETE", url: `/me/templates/${free}`, headers: buyerH });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal((await prisma.galleryItem.findUniqueOrThrow({ where: { id: free } })).gets, 0);
    assert.equal((await app.inject({ method: "GET", url: "/me/templates", headers: buyerH })).json().length, 0);
  });
});
