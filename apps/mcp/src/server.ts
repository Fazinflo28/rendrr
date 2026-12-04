// Rendrr MCP server: one URL for everyone, OAuth login through Supabase Auth (its OAuth 2.1 server, dynamic client
// registration), Streamable HTTP. Every tool call is forwarded to the API server with the login it
// verified; the API does the work.
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { MCP_RATE_LIMIT_PER_MIN } from "@rendrr/shared";
import express, { type NextFunction, type Request, type Response } from "express";
import { buildServer, type Who } from "./build";
import { ICON_FILES, ICON_LINKS, iconBytes } from "./icons";
import { hostLine } from "./hosts";
import { useKnownProtocolVersion } from "./protocol";
import { internalSecret } from "./secret";
import { authServerMetadata, protectedResource, supabaseLogin, verifySupabase } from "./supabase";

const API = (process.env.API_INTERNAL_URL || process.env.PUBLIC_API_URL || "http://localhost:4000").replace(/\/$/, "");
const SECRET = internalSecret();
const WEB = (process.env.PUBLIC_WEB_URL || "").replace(/\/$/, "");
if (!SECRET) console.warn("[mcp] INTERNAL_API_SECRET is not set: tool calls will be refused by the API");
else if (!process.env.INTERNAL_API_SECRET) console.warn("[mcp] INTERNAL_API_SECRET is empty here: using the secret from the old Clerk key until it is set");
const SUPABASE = supabaseLogin();
if (SUPABASE) console.log(`[mcp] logins through Supabase Auth (${process.env.SUPABASE_URL})`);
else console.warn("[mcp] SUPABASE_URL is not set: logins will fail");

// ---------------- which AI is calling ----------------
// Supabase: the client's own name from initialize, else its user agent.
const clientNames = new Map<string, { name: string; at: number }>();
async function who(req: Request): Promise<Who> {
  const auth = (req as Request & { auth?: AuthInfo }).auth!;
  const clerkId = String((auth.extra as { userId?: string })?.userId || "");
  const key = `${clerkId}:${auth.clientId}`;
  const body = req.body as { method?: string; params?: { clientInfo?: { name?: string } } } | undefined;
  if (body?.method === "initialize" && body.params?.clientInfo?.name) clientNames.set(key, { name: body.params.clientInfo.name, at: Date.now() });
  const name = clientNames.get(key)?.name || String(req.headers["user-agent"] || "AI").slice(0, 60);
  const kind = /openai|chatgpt|gpt/i.test(name) ? "chatgpt" : "claude";
  const display = /claude|anthropic/i.test(name) ? "Claude" : kind === "chatgpt" ? "ChatGPT" : name;
  return { clerkId, kind, name: display };
}

// ---------------- HTTP ----------------
const app = express();
app.set("trust proxy", true);
// The Rendrr mark (before the login middleware): AI chats show it next to "Using Rendrr", and favicon fetchers find it.
for (const [path, f] of Object.entries(ICON_FILES)) {
  app.get(path, (_req, res) => { res.set({ "Content-Type": f.type, "Cache-Control": "public, max-age=86400", "Access-Control-Allow-Origin": "*" }).send(iconBytes(f.file)); });
}
app.use(express.json({ limit: "8mb" })); // a create_graphic call carries up to 1 MB of code; a comment from the app up to 4 pictures
app.get("/.well-known/oauth-protected-resource", protectedResource);
app.get("/.well-known/oauth-protected-resource/mcp", protectedResource);
app.get("/.well-known/oauth-authorization-server", authServerMetadata);
app.get("/health", (_req, res) => { res.json({ ok: true, service: "rendrr-mcp", api: API.replace(/\/\/.*@/, "//") }); });
app.get("/", (req, res) => {
  // An MCP client opening a stream on the root gets the same answer as on /mcp, not the web page.
  if (String(req.headers.accept || "").includes("text/event-stream")) { res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Use POST." }, id: null }); return; }
  // Security: the Host header is the caller's to write, so only a plain host name goes into the page.
  const host = req.get("host") || "";
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) { res.status(400).type("text/plain").send("Bad host"); return; }
  const proto = req.protocol === "http" ? "http" : "https";
  const url = `${proto}://${host}/mcp`;
  res.type("text/html").send(`<!doctype html><meta charset=utf8><title>Rendrr</title>${ICON_LINKS}<meta property="og:image" content="${proto}://${host}/icon.png"><body style="font:15px system-ui;padding:40px;max-width:640px;line-height:1.6"><img src="/icon-192.png" width="56" height="56" alt="Rendrr" style="border-radius:12px"><h1>Rendrr for Claude and ChatGPT</h1><p>Add this URL as a custom connector:</p><pre style="background:#f4f4f5;padding:12px;border-radius:8px">${url}</pre><p>Claude Code: <code>claude mcp add --transport http rendrr ${url}</code></p>${WEB ? `<p><a href="${WEB}/connect">Open Rendrr</a></p>` : ""}`);
});

// Per user: 120 tool calls a minute.
const hits = new Map<string, number[]>();
function rateLimit(req: Request, res: Response, next: NextFunction) {
  const auth = (req as Request & { auth?: AuthInfo }).auth;
  const key = String((auth?.extra as { userId?: string })?.userId || req.ip);
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < 60_000);
  // Security: a JSON-RPC batch (an array) counts each call in it, so a batch cannot get round the limit.
  const msgs = (Array.isArray(req.body) ? req.body : [req.body]) as ({ method?: string } | null)[];
  const calls = msgs.filter((m) => m?.method === "tools/call").length;
  if (calls && list.length + calls > MCP_RATE_LIMIT_PER_MIN) {
    res.status(429).json({ jsonrpc: "2.0", error: { code: -32000, message: "Too many Rendrr tool calls. Wait a minute and try again." }, id: Array.isArray(req.body) ? null : (req.body as { id?: unknown })?.id ?? null });
    return;
  }
  for (let k = 0; k < calls; k++) list.push(now);
  hits.set(key, list);
  next();
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of hits) if (!v.some((t) => now - t < 60_000)) hits.delete(k);
  // Names of the AIs seen, kept a day (the list only grew: audit #9).
  for (const [k, v] of clientNames) if (now - v.at > 24 * 3600_000) clientNames.delete(k);
}, 60_000).unref();

// The Supabase token is checked; every failure is a 401.
async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const deny = () => {
    res.status(401).set({ "WWW-Authenticate": `Bearer resource_metadata=${req.protocol}://${req.get("host")}/.well-known/oauth-protected-resource${req.originalUrl}` }).json({ error: "Unauthorized" });
  };
  try {
    const m = /^Bearer ([A-Za-z0-9._~+/=-]+)$/.exec(String(req.headers.authorization || ""));
    if (!m) return deny();
    const info = SUPABASE ? await verifySupabase(m[1]) : null;
    if (!info) return deny();
    (req as Request & { auth?: AuthInfo }).auth = info;
    next();
  } catch (e) {
    console.error("[mcp] auth check failed:", (e as Error).message);
    deny();
  }
}

const newerVersions = new Set<string>();

// Also at the root: a connector added as plain https://mcp.rendrr.live (no /mcp) works the same.
app.post(["/mcp", "/"], requireAuth, rateLimit, async (req, res) => {
  try {
    const w = await who(req);
    if (!w.clerkId) { res.status(401).json({ error: "Unauthorized" }); return; }
    const server = buildServer(w, `${req.protocol}://${req.get("host")}`);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    const body = req.body as { method?: string } | { method?: string }[] | undefined;
    const method = Array.isArray(body) ? body.map((m) => m?.method).join(",") : body?.method || "?";
    if (method.includes("initialize")) { const line = hostLine(String(req.get("host") || "?"), w.clerkId, w.name); if (line) console.log(line); }
    const sent = useKnownProtocolVersion(req);
    if (sent && !newerVersions.has(sent)) { newerVersions.add(sent); console.warn(`[mcp] a client asks for protocol ${sent}, newer than this server knows: answered as the newest it knows`); }
    // Why a request was refused (the SDK answers 400 before any tool runs), so it shows in the logs.
    transport.onerror = (e) => console.warn(`[mcp] ${method}: ${e.message}`);
    res.on("finish", () => { if (res.statusCode >= 400) console.warn(`[mcp] ${res.statusCode} for ${method} (protocol ${req.headers["mcp-protocol-version"] || "none"}${sent ? `, asked ${sent}` : ""})`); });
    res.on("close", () => { transport.close().catch(() => {}); server.close().catch(() => {}); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    console.error("[mcp] request failed:", (e as Error).message);
    if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Rendrr hit a problem. Try again." }, id: null });
  }
});
// Stateless server: no server-initiated streams or sessions to delete.
app.get("/mcp", (_req, res) => { res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Use POST." }, id: null }); });
app.delete("/mcp", (_req, res) => { res.status(405).set("Allow", "POST").end(); });

// A stray promise must never take the connector down for everyone.
process.on("unhandledRejection", (e) => console.error("[mcp] unhandled rejection:", (e as Error)?.message || e));

const port = Number(process.env.PORT || 4100);
const host = process.env.HOST || "::";
const srv = app.listen(port, host, () => console.log(`[mcp] listening on ${port}`));
srv.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code === "EAFNOSUPPORT") app.listen(port, "0.0.0.0", () => console.log(`[mcp] listening on ${port} (IPv4)`));
  else throw e;
});
