// The connector as Claude sees it, against a stand-in API: the editing skill in the instructions, the get_editing_skill
// tool, the skill resource and prompt; open_projects opens the Rendrr app (a ui:// resource of the MCP Apps type, its
// video allowed from the storage the API names) and hands it structured data; the app's own tools are hidden from
// the AI and forwarded as the user. Run: pnpm --filter @rendrr/mcp test
import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import { after, before, describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

const calls: { path: string; body: unknown; headers: IncomingMessage["headers"] }[] = [];
const api = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : undefined;
  calls.push({ path: req.url || "", body, headers: req.headers });
  res.setHeader("content-type", "application/json");
  if (req.url === "/internal/app-config") return res.end(JSON.stringify({ mediaOrigins: ["https://bucket.storage.example", "javascript:alert(1)"], uploadOrigins: ["https://api.rendrr.example", "data:x"] }));
  if (req.url === "/internal/tools/open_projects") return res.end(JSON.stringify({ text: "Showing the Rendrr app with 1 edit.", data: { projects: [{ id: "p1", name: "Reel" }], total: 1, offset: 0, open: null, webUrl: "https://app.rendrr.live" } }));
  if (req.url === "/internal/tools/app_add_comment") return res.end(JSON.stringify({ text: "Comment added.", data: { project: { id: "p1" }, comments: [{ id: "c1", time: 1.5, text: (body as { text: string }).text }] } }));
  if (req.url === "/internal/tools/get_editing_skill") return res.end(JSON.stringify({ text: "# Rendrr Editing Skill" }));
  if (req.url === "/internal/tools/create_graphic") return res.end(JSON.stringify({ text: "Graphic g1 is recording." }));
  if (req.url === "/internal/tools/check_edit") return res.end(JSON.stringify({ text: "Check of v2", data: { ignored: true } }));
  if (req.url === "/internal/tools/render_samples") return res.end(JSON.stringify({ text: "Samples of v3", images: [], data: { open: null, webUrl: "https://app.rendrr.live", samples: { renderId: "rs1", status: "done", items: [{ kind: "frame", at: 1 }] } } }));
  res.statusCode = 404;
  res.end(JSON.stringify({ error: { message: "There is no tool called that." } }));
});

describe("the connector", () => {
  let client: Client;
  before(async () => {
    await new Promise<void>((r) => api.listen(0, "127.0.0.1", () => r()));
    process.env.API_INTERNAL_URL = `http://127.0.0.1:${(api.address() as { port: number }).port}`;
    process.env.INTERNAL_API_SECRET = "s3cret";
    const { buildServer } = await import("../src/build");
    const server = buildServer({ clerkId: "user_1", kind: "claude", name: "Claude" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "claude-ai", version: "1.0.0" });
    await Promise.all([server.connect(a), client.connect(b)]);
  });
  after(async () => { await client.close(); api.close(); });

  it("new fields keep their types for a new chat, and take text from a chat with an older tool list", async () => {
    const { tools } = await client.listTools();
    const p = tools.find((t) => t.name === "create_graphic")!.inputSchema.properties as Record<string, { type?: string }>;
    assert.equal(p.edits.type, "array");
    assert.equal(p.replace.type, "boolean");
    assert.equal((tools.find((t) => t.name === "get_render")!.inputSchema.properties as Record<string, { type?: string }>).wait_seconds.type, "number");
    // An older tool list does not know edits or replace, so the chat sends them as text.
    const r = await client.callTool({ name: "create_graphic", arguments: { codeFrom: "g1", edits: '[{"find":"#FFC400","replace":"#38E07B"}]', replace: "true" } });
    assert.ok(!r.isError, JSON.stringify(r.content));
    assert.deepEqual(calls.at(-1)!.body, { codeFrom: "g1", edits: [{ find: "#FFC400", replace: "#38E07B" }], replace: true });
  });

  it("comes with the editing skill: instructions, a tool, a resource and a prompt", async () => {
    const ins = client.getInstructions() || "";
    assert.match(ins, /call get_editing_skill once and follow it/);
    assert.match(ins, /render_preview ONCE/);
    const { tools } = await client.listTools();
    assert.ok(tools.some((t) => t.name === "get_editing_skill" && t.annotations?.readOnlyHint === true));
    assert.ok(tools.some((t) => t.name === "check_edit" && t.annotations?.readOnlyHint === true));
    const r = await client.callTool({ name: "get_editing_skill", arguments: {} });
    assert.match((r.content as { text: string }[])[0].text, /^# Rendrr Editing Skill/);
    const { resources } = await client.listResources();
    assert.ok(resources.some((x) => x.uri === "skill://rendrr/editing-skill/SKILL.md"));
    const skill = await client.readResource({ uri: "skill://rendrr/editing-skill/SKILL.md" });
    assert.match(String((skill.contents[0] as { text: string }).text), /## The rules \(never break these\)/);
    const { prompts } = await client.listPrompts();
    assert.deepEqual(prompts.map((p) => p.name).sort(), ["edit-footage", "editing-skill", "work-through-comments"]);
    const p = await client.getPrompt({ name: "editing-skill" });
    assert.match(String((p.messages[0].content as { text: string }).text), /Use this editing skill for every Rendrr edit/);
    const edit = await client.getPrompt({ name: "edit-footage", arguments: { videoId: "v1", styleId: "s1" } });
    assert.match(String((edit.messages[0].content as { text: string }).text), /check_edit \(no render\)[\s\S]*render_preview ONCE/);
  });

  it("open_projects opens the Rendrr app; the app's tools are hidden from the AI", async () => {
    const { tools } = await client.listTools();
    const open = tools.find((t) => t.name === "open_projects")!;
    // The page's address carries a hash of the page, so a host that keeps pages by address fetches a changed one.
    const { APP_URI, APP_HTML } = await import("../src/build");
    const { createHash } = await import("node:crypto");
    assert.equal(APP_URI, `ui://rendrr/projects-${createHash("sha256").update(APP_HTML).digest("hex").slice(0, 12)}.html`);
    // The MCP Apps keys, and ChatGPT's names for the same (its widget template, a widget that may call tools).
    assert.deepEqual(open._meta, { ui: { resourceUri: APP_URI }, "ui/resourceUri": APP_URI, "openai/outputTemplate": APP_URI, "openai/widgetAccessible": true, "openai/toolInvocation/invoking": "Opening Rendrr…", "openai/toolInvocation/invoked": "Rendrr is open" });
    for (const name of ["app_list_projects", "app_get_project", "app_add_comment", "app_resolve_comment", "app_render_preview"]) {
      const t = tools.find((x) => x.name === name);
      assert.ok(t, name);
      assert.deepEqual((t!._meta as { ui: { visibility: string[] } }).ui.visibility, ["app"], name);
      assert.equal((t!._meta as Record<string, unknown>)["openai/visibility"], "private", name);
    }
    // Other tools carry no app.
    assert.equal(tools.find((t) => t.name === "apply_edits")!._meta, undefined);
  });

  it("the app is an MCP Apps page whose video and pictures may come from the storage the API names, its fonts from Google Fonts, nothing else", async () => {
    const { resources } = await client.listResources();
    const { APP_URI } = await import("../src/build");
    const res = resources.find((x) => x.uri === APP_URI)!;
    assert.equal(res.mimeType, "text/html;profile=mcp-app");
    const read = await client.readResource({ uri: APP_URI });
    // The first address and any earlier one (a chat started before the page changed) answer with the newest page.
    for (const uri of ["ui://rendrr/projects.html", "ui://rendrr/projects-9bbc3bd8ed5a.html", "ui://rendrr/projects-f0a76ef9a738.html"]) {
      const old = await client.readResource({ uri });
      assert.equal((old.contents[0] as { text: string }).text, (read.contents[0] as { text: string }).text, uri);
      assert.equal(old.contents[0].uri, uri);
      assert.deepEqual((old.contents[0] as { _meta: unknown })._meta, (read.contents[0] as { _meta: unknown })._meta, uri);
    }
    await assert.rejects(client.readResource({ uri: "ui://rendrr/other.html" }));
    const c = read.contents[0] as { mimeType: string; text: string; _meta: { ui: { csp: { resourceDomains: string[]; connectDomains: string[] }; prefersBorder: boolean } } };
    assert.equal(c.mimeType, "text/html;profile=mcp-app");
    assert.match(c.text, /^<!doctype html>/);
    assert.match(c.text, /ui\/initialize/);
    // Nothing loaded from elsewhere but the web app's fonts: no script files, no other style file, no outside src,
    // href or url(), no fetch or @import.
    assert.equal((c.text.match(/<link[^>]+href=/g) || []).length, 1);
    assert.match(c.text, /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2\?family=Inter:[^"]+&family=Space\+Grotesk:wght@700&display=swap">/);
    // One request of its own: Add files sends the file the user chose to the one-time link app_upload_link gave (its
    // origin is the only connectDomain); nothing else.
    assert.equal((c.text.match(/XMLHttpRequest/g) || []).length, 1, "one XMLHttpRequest: Add files");
    assert.match(c.text, /const d = await callTool\("app_upload_link"[^\n]+\n[^\n]+\n\s+const out = await sendFile\(d\.url, f, it\);/, "it sends only to the link app_upload_link gave");
    assert.doesNotMatch(c.text.replace(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/[^"]+">/, "").replace("new XMLHttpRequest()", ""), /<script[^>]+src=|<link[^>]+href=|(?:src|href)=["']https?:|url\(["']?https?:|@import|\bfetch\(|XMLHttpRequest|new WebSocket/, "no outside scripts, styles or loads in the page");
    assert.deepEqual(c._meta.ui.csp, { resourceDomains: ["https://bucket.storage.example", "https://fonts.googleapis.com", "https://fonts.gstatic.com"], connectDomains: ["https://api.rendrr.example"] });
    // ChatGPT reads the same as openai/widgetCSP.
    assert.deepEqual((c._meta as Record<string, unknown>)["openai/widgetCSP"], { resource_domains: ["https://bucket.storage.example", "https://fonts.googleapis.com", "https://fonts.gstatic.com"], connect_domains: ["https://api.rendrr.example"] });
    assert.deepEqual((c._meta.ui as any).permissions, { clipboardWrite: {} }, "it asks to copy (the Share link)");
  });

  it("open_projects and the app's tools give the app structured data, forwarded as the user", async () => {
    const r = await client.callTool({ name: "open_projects", arguments: {} });
    assert.equal((r.content as { text: string }[])[0].text, "Showing the Rendrr app with 1 edit.");
    assert.equal((r.structuredContent as { total: number }).total, 1);
    const add = await client.callTool({ name: "app_add_comment", arguments: { projectId: "p1", time: 1.5, text: "Too long" } });
    assert.equal((add.structuredContent as { comments: { text: string }[] }).comments[0].text, "Too long");
    const last = calls.filter((x) => x.path === "/internal/tools/app_add_comment").pop()!;
    assert.deepEqual(last.body, { projectId: "p1", time: 1.5, text: "Too long" });
    assert.equal(last.headers["x-rendrr-clerk-id"], "user_1");
    assert.equal(last.headers["x-internal-secret"], "s3cret");
    // A tool that does not open the app gives the AI text only.
    const chk = await client.callTool({ name: "check_edit", arguments: { projectId: "p1" } });
    assert.equal(chk.structuredContent, undefined);
    // Bad input is refused before it reaches Rendrr.
    const bad = await client.callTool({ name: "app_add_comment", arguments: { projectId: "p1", time: -1, text: "x" } });
    assert.equal(bad.isError, true);
  });

  it("render_samples opens the app on the samples (the card's data in structuredContent); get_samples and app_get_samples are there", async () => {
    const { tools } = await client.listTools();
    const rs = tools.find((t) => t.name === "render_samples")!;
    assert.equal((rs._meta as { ui: { resourceUri: string } }).ui.resourceUri.startsWith("ui://rendrr/projects-"), true);
    const props = rs.inputSchema.properties as Record<string, { type?: string }>;
    assert.equal(props.frames.type, "array"); assert.equal(props.clips.type, "array");
    assert.ok(tools.some((t) => t.name === "get_samples" && !t._meta));
    assert.deepEqual((tools.find((t) => t.name === "app_get_samples")!._meta as { ui: { visibility: string[] } }).ui.visibility, ["app"]);
    const r = await client.callTool({ name: "render_samples", arguments: { projectId: "p1", frames: [{ at: 1, note: "the hook" }], clips: [{ start: 3 }] } });
    assert.equal((r.structuredContent as { samples: { renderId: string } }).samples.renderId, "rs1");
    assert.deepEqual(calls.at(-1)!.body, { projectId: "p1", frames: [{ at: 1, note: "the hook" }], clips: [{ start: 3 }] });
    // More than 8 frames is refused before it reaches Rendrr.
    const many = await client.callTool({ name: "render_samples", arguments: { projectId: "p1", frames: Array.from({ length: 9 }, (_, k) => ({ at: k })) } });
    assert.equal(many.isError, true);
  });
});
