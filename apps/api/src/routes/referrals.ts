// Refer and earn, the creator program, and their admin side (review creator sets, mark payouts sent).
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AdminBatchDecision, AdminCreatorVideoPatch, AdminPayoutInput, CreatorVideoInput, PayoutToInput, ReferralCodeInput } from "@rendrr/shared";
import { authenticate } from "../auth";
import { assertAdmin } from "../services/admin";
import {
  addCreatorVideo, adminCreatorQueue, adminDecideBatch, adminMarkPaid, adminPayouts, adminReviewVideo, claimReferral, creatorProgram,
  referralDashboard, removeCreatorVideo, sendCreatorBatch, setPayoutTo,
} from "../services/referrals";
import { allowBlockedSignup, blockedSignups } from "../services/signupGuard";

export default async function referrals(app: FastifyInstance) {
  app.register(async (a) => {
    a.addHook("preHandler", authenticate);
    a.get("/referrals", async (req) => referralDashboard(req.user!.id));
    a.post("/referrals/claim", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req) => {
      await claimReferral(req.user!.id, ReferralCodeInput.parse(req.body).code);
      return referralDashboard(req.user!.id);
    });
    a.post("/earn/payout-to", async (req) => setPayoutTo(req.user!.id, PayoutToInput.parse(req.body).to));
    a.get("/creator-program", async (req) => creatorProgram(req.user!.id));
    a.post("/creator-program/videos", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req) => addCreatorVideo(req.user!.id, CreatorVideoInput.parse(req.body).url));
    a.delete("/creator-program/videos/:id", async (req) => removeCreatorVideo(req.user!.id, (req.params as { id: string }).id));
    a.post("/creator-program/send", async (req) => sendCreatorBatch(req.user!.id));
  });
  app.register(async (a) => {
    a.addHook("preHandler", authenticate);
    a.addHook("preHandler", async (req) => { await assertAdmin(req.user!.id); });
    a.get("/admin/creator-program", async (req) => adminCreatorQueue(z.object({ status: z.enum(["review", "approved", "rejected", "all"]).optional() }).parse(req.query).status));
    a.patch("/admin/creator-program/videos/:id", async (req) => adminReviewVideo((req.params as { id: string }).id, AdminCreatorVideoPatch.parse(req.body)));
    a.post("/admin/creator-program/sets/:id", async (req) => { const b = AdminBatchDecision.parse(req.body); return adminDecideBatch(req.user!.id, (req.params as { id: string }).id, b.decision, b.note); });
    a.get("/admin/payouts", async () => adminPayouts());
    a.get("/admin/signup-blocks", async () => blockedSignups());
    a.post("/admin/signup-blocks/:id/allow", async (req) => allowBlockedSignup(req.user!.id, (req.params as { id: string }).id));
    a.post("/admin/payouts/:userId", async (req) => adminMarkPaid(req.user!.id, (req.params as { userId: string }).userId, AdminPayoutInput.parse(req.body ?? {})));
  });
}
