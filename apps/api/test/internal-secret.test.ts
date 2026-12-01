// The MCP server's calls to the API: accepted with INTERNAL_API_SECRET only (the secret once worked out from the Clerk
// key is gone with Clerk); anything else is refused. Needs a database (.env).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

process.env.INTERNAL_API_SECRET = "test-internal-secret";
process.env.LOG_LEVEL = process.env.TEST_LOG || "silent";
const ready = !!process.env.DATABASE_URL && !!process.env.REDIS_URL;
const run = Math.random().toString(36).slice(2, 8);

describe("the MCP server's secret", { skip: !ready && "needs DATABASE_URL and REDIS_URL" }, async () => {
  const { prisma } = await import("@rendrr/db");
  const { redis } = await import("@rendrr/core");
  const { createHmac } = await import("node:crypto");
  const oldClerkWay = (k: string) => createHmac("sha256", k).update("rendrr-internal-api-v1").digest("hex");
  const { buildServer } = await import("../src/server");
  let app: Awaited<ReturnType<typeof buildServer>>;
  const clerkId = `isec_${run}`;
  const call = (secret: string) => app.inject({ method: "GET", url: "/folders", headers: { "x-internal-secret": secret, "x-rendrr-clerk-id": clerkId } });
  before(async () => {
    app = await buildServer();
    // Already a user (an old Clerk-style login id).
    const u = await prisma.user.create({ data: { clerkId, email: `isec-${run}@test.rendrr.dev`, name: "Isec" } });
    await prisma.folder.create({ data: { userId: u.id, name: "Edits", workspace: "Isec's Workspace" } });
  });
  after(async () => {
    await prisma.folder.deleteMany({ where: { user: { clerkId } } });
    await prisma.user.deleteMany({ where: { clerkId } });
    await app.close(); await redis().quit().catch(() => {});
  });

  it("accepts the secret set, and the one from the old Clerk key while it is set; refuses anything else", async () => {
    assert.equal((await call("test-internal-secret")).statusCode, 200);
    assert.equal((await call("wrong")).statusCode, 401);
    assert.equal((await call(oldClerkWay("sk_some_other_key"))).statusCode, 401);
    process.env.CLERK_SECRET_KEY = "sk_test_internal_secret_check";
    assert.equal((await call(oldClerkWay("sk_test_internal_secret_check"))).statusCode, 200);
    delete process.env.CLERK_SECRET_KEY;
  });
});
