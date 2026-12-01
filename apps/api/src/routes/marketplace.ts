// The template marketplace: templates are open to everyone on Explore; a library and earnings need a login.
import { PriceInput } from "@rendrr/shared";
import type { FastifyInstance } from "fastify";
import { authenticate } from "../auth";
import { creatorEarnings, forgetTemplate, getTemplate, myTemplates, setTemplatePrice } from "../services/marketplace";

export default async function marketplace(app: FastifyInstance) {
  app.addHook("preHandler", authenticate);
  const idOf = (req: { params: unknown }) => (req.params as { id: string }).id;
  // One tap: a free template goes into the library; a paid one answers 402 premium-soon until payments are on.
  app.post("/gallery/:id/get", async (req) => getTemplate(req.user!.id, idOf(req)));
  app.patch("/gallery/:id/price", async (req) => setTemplatePrice(req.user!.id, idOf(req), PriceInput.parse(req.body ?? {}).priceCents));
  app.get("/me/templates", async (req) => myTemplates(req.user!.id));
  app.delete("/me/templates/:id", async (req) => forgetTemplate(req.user!.id, idOf(req)));
  app.get("/me/earnings", async (req) => creatorEarnings(req.user!.id));
}
