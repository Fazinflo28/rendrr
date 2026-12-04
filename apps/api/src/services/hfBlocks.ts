// HyperFrames registry blocks (heygen-com/hyperframes, Apache 2.0) as Rendrr templates: list_library kind "block" lists
// them, create_graphic block {name, params} makes one a custom graphic of yours (its code: the block's page with GSAP,
// its pictures and fonts put in, and a shim that plays its timeline on Rendrr's clock; see hfBlockHtml). The block's
// files are read once from the pinned commit and kept in storage.
import { AppError, getText, headObject, notFound, putObject } from "@rendrr/core";
import { HF_BLOCKS, HF_COMMIT, PREFIX, assetMime, hfBlockHtml, hfBlockParams, type HfBlock } from "@rendrr/shared";

const GSAP_URL = "https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js";
const fileUrl = (b: HfBlock, path: string) => `https://cdn.jsdelivr.net/gh/heygen-com/hyperframes@${HF_COMMIT}/registry/blocks/${b.name}/${path}`;

export const hfBlock = (name: string) => HF_BLOCKS.find((b) => b.name === name.replace(/^hf_/, ""));

async function fetchBytes(url: string): Promise<Buffer> {
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new AppError(`Rendrr could not read the block's file (${r.status}). Try again in a minute.`, 502, "block-fetch");
  return Buffer.from(await r.arrayBuffer());
}

/** The block's code as a Rendrr graphic (made once per block, kept in storage). */
export async function hfBlockCode(b: HfBlock): Promise<string> {
  const key = `${PREFIX.graphics}hf-blocks/${HF_COMMIT.slice(0, 12)}/${b.name}.html`;
  if (await headObject(key)) return getText(key);
  const [html, gsap] = await Promise.all([fetchBytes(fileUrl(b, b.file)), fetchBytes(GSAP_URL)]);
  const assets: Record<string, string> = {};
  await Promise.all(b.assets.filter((a) => !/\.(txt|md)$/i.test(a)).map(async (a) => {
    assets[a] = `data:${assetMime(a)};base64,${(await fetchBytes(fileUrl(b, a))).toString("base64")}`;
  }));
  const code = hfBlockHtml(html.toString("utf8"), b, { gsap: gsap.toString("utf8"), assets });
  await putObject(key, code, "text/html");
  return code;
}

const varLine = (v: HfBlock["vars"][number]) =>
  `${v.id} (${v.type}${v.portrays?.length ? `, ${v.portrays.join("/")}` : ""}) ${v.label}: default ${v.default === "placeholder:logo" ? "a placeholder mark (send the brand's logo as a data: URL)" : JSON.stringify(v.default)?.slice(0, 90)}`;

export function listBlocks(): string {
  return [`BLOCKS: ${HF_BLOCKS.length} ready motion graphics (from HyperFrames, Apache 2.0), each a GSAP timeline measured from a real video. name | size | length | what it does | its params. Make one yours: create_graphic {block: {name, params}} (params: its words and pictures; the rest keep their defaults), then place it with add_graphic or change it with codeFrom and edits.`,
    ...HF_BLOCKS.map((b) => `${b.name} | ${b.size.join("x")} | ${b.seconds}s | ${b.title}: ${b.about}${b.vars.length ? ` | params: ${b.vars.map((v) => v.id).join(", ")}` : ""}`)].join("\n");
}

/** create_graphic block: the block's code, its params with the ones sent, and the words for the answer. */
export async function blockGraphic(i: { name: string; params?: Record<string, unknown> }) {
  const b = hfBlock(i.name);
  if (!b) throw notFound(`No block "${i.name}". list_library {kind: "block"} lists them.`);
  const known = new Set(b.vars.map((v) => v.id));
  const unknown = Object.keys(i.params ?? {}).filter((k) => !known.has(k) && k !== "data");
  if (unknown.length) throw new AppError(`Block ${b.name} has no param ${unknown.join(", ")}. Its params: ${b.vars.map((v) => v.id).join(", ") || "none"}.`, 400, "bad-block");
  const code = await hfBlockCode(b);
  const params = { ...hfBlockParams(b), ...(i.params ?? {}) };
  const lead = `Made the block "${b.title}" (${b.name}, ${b.size.join("x")}, ${b.seconds}s; from HyperFrames, Apache 2.0) as a graphic of yours. Params (each add_graphic placement can send other values):\n${b.vars.map(varLine).join("\n") || "none"}\n`;
  return { b, code, params, lead };
}
