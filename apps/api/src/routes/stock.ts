// Stock footage and AI video services: connect with your own key, search, import into the library (or an edit), and
// generate with Higgsfield. Imports and generations are jobs the page polls.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authenticate } from "../auth";
import { connectProvider, disconnectProvider, generateClip, HF_MODELS, importStock, importStockLink, jobView, listConnections, providerOf, recentJobs, searchStock } from "../services/stock";

const Opts = { projectId: z.string().min(1).max(80).nullish(), libraryFolder: z.string().min(1).max(200).nullish() };
const Import = z.object({ id: z.string().min(1).max(200), title: z.string().max(300).nullish(), thumb: z.string().max(2000).nullish(), ...Opts });
const Link = z.object({ url: z.string().min(1).max(4000), title: z.string().max(300).nullish(), ...Opts });
const Gen = z.object({ model: z.string().max(40).nullish(), prompt: z.string().min(1).max(2000), aspect: z.string().max(10).nullish(), duration: z.number().int().min(1).max(30).nullish(),
  imageUrl: z.string().max(4000).nullish(), imageVideoId: z.string().max(80).nullish(), ...Opts });

export default async function stock(app: FastifyInstance) {
  app.addHook("preHandler", authenticate);
  const P = (req: { params: unknown }) => providerOf((req.params as { provider: string }).provider);
  app.get("/stock/providers", async (req) => ({ providers: await listConnections(req.user!.id), models: HF_MODELS }));
  app.put("/stock/providers/:provider", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (req) => connectProvider(req.user!.id, P(req), (req.body || {}) as Record<string, unknown>));
  app.delete("/stock/providers/:provider", async (req) => { await disconnectProvider(req.user!.id, P(req)); return { ok: true }; });
  app.get("/stock/:provider/search", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const orientation = q.orientation === "portrait" || q.orientation === "landscape" ? q.orientation : null;
    return searchStock(req.user!.id, P(req), q.q || "", { page: Number(q.page) || 1, perPage: Number(q.perPage) || 24, orientation });
  });
  app.post("/stock/:provider/import", { config: { rateLimit: { max: 40, timeWindow: "1 minute" } } }, async (req) => { const b = Import.parse(req.body); return importStock(req.user!.id, P(req), b.id, b); });
  app.post("/stock/:provider/link", { config: { rateLimit: { max: 40, timeWindow: "1 minute" } } }, async (req) => { const b = Link.parse(req.body); return importStockLink(req.user!.id, P(req), b.url, b); });
  app.post("/stock/higgsfield/generate", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (req) => generateClip(req.user!.id, Gen.parse(req.body)));
  app.get("/stock/jobs", async (req) => ({ jobs: await recentJobs(req.user!.id) }));
  app.get("/stock/jobs/:id", async (req) => jobView(req.user!.id, (req.params as { id: string }).id));
}
