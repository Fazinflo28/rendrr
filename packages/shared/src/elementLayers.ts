// The elements of a picture (python/elements.py) and the picture rebuilt from them as layers: create_graphic layersFrom. Each
// image, icon and text is its own cut-out picture, buttons, cards and shapes are boxes the graphic draws (their colour
// and corners), the background is a plate with everything painted out. The graphic is an ordinary custom graphic: each
// layer is a div with data-el="E3", so a later create_graphic with codeFrom and edits can animate any of them.

export type ElementType = "text" | "image" | "icon" | "button" | "card" | "shape";
/** How an element comes on in a reference's scene (elements.py on a video). */
export type ElementIn = { kind: "there" | "fade" | "slide"; t: number; ms?: number; dir?: string; px?: number; easing?: string | null; ease?: [number, number, number, number] | null };
export type PictureElement = { id: string; type: ElementType; box: [number, number, number, number]; color: string; radius?: number; parent?: string; in?: ElementIn;
  /** Every move over its scene, frame by frame (python/frame_match.py curve): position and size in the video's pixels. */
  moves?: { prop: "x" | "y" | "w" | "h" | "ink"; from: number; to?: number; peak?: number; pulse?: true; start: number; seconds: number; frames: number; overshootPct?: number; anticipationPct?: number; ease?: string; css?: string }[] };
export type PictureElements = { size: [number, number]; background: string; elements: PictureElement[]; counts: Record<ElementType, number> };
/** A scene of a reference video, its elements read on its settled frame. */
export type SceneElements = PictureElements & { start: number; end: number; at: number };

const pct = (v: number) => `${Math.round(v * 100000) / 1000}%`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** The elements in one line each, for the AI. */
export function pictureElementsText(p: PictureElements): string[] {
  const c = p.counts;
  const L = [`${p.elements.length} elements on ${p.background}: ${(["text", "image", "icon", "button", "card", "shape"] as const).filter((k) => c[k]).map((k) => `${c[k]} ${k}${c[k] === 1 ? "" : "s"}`).join(", ")}.`];
  for (const e of p.elements) L.push(`${e.id} ${e.type} at ${pct(e.box[0])} ${pct(e.box[1])}, ${pct(e.box[2])} wide ${pct(e.box[3])} tall, ${e.color}${e.radius ? `, corners ${Math.round(e.radius * 100)}%` : ""}${e.parent ? `, in ${e.parent}` : ""}${e.in ? `; ${inWords(e.in)}` : ""}`);
  return L;
}
export function inWords(i: ElementIn): string {
  if (i.kind === "there") return "already there";
  const curve = i.ease ? `cubic-bezier(${i.ease.join(",")})` : i.easing ?? "";
  return i.kind === "slide" ? `slides ${i.dir} ${i.px} px at ${i.t.toFixed(2)}s over ${i.ms} ms ${curve}` : `fades in at ${i.t.toFixed(2)}s over ${i.ms} ms ${curve}`;
}

export type LayerOpts = {
  /** Each layer's picture (an image, icon or text cut out) as a data: URL, with its box (it can be a little bigger than the element). */
  pictures: Record<string, { url: string; box: [number, number, number, number] }>;
  plate: string;
  /** Live text in place of a text's cut-out: { E5: { text, font, weight } } (the font as installed, the colour measured). */
  texts?: Record<string, { text: string; font?: string; weight?: number }>;
  /** "pop": every layer comes on in reading order, settling (0.06 s apart); "reference": as the reference's scene did
   *  (each element's measured entrance); "none": all there from the start. */
  entrance?: "pop" | "reference" | "none";
  seconds: number;
};

/** The graphic's code: the picture rebuilt layer by layer. */
export function layersGraphicHtml(p: PictureElements, o: LayerOpts): string {
  const [W, H] = p.size;
  const byId = new Map(p.elements.map((e) => [e.id, e]));
  // Top-level layers sit on the stage; a child sits in its parent's box (so it moves with it).
  const kids = new Map<string, PictureElement[]>();
  for (const e of p.elements) if (e.parent && byId.has(e.parent)) kids.set(e.parent, [...(kids.get(e.parent) ?? []), e]);
  const order = [...p.elements].sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
  const rank = new Map(order.map((e, k) => [e.id, k]));
  const css: string[] = [];
  const anim = (e: PictureElement, within?: PictureElement) => {
    const mode = o.entrance ?? "pop";
    if (mode === "none") return "";
    // A label moves with its button (it sits inside it): its own entrance only when the reference shows one apart.
    if (within && (mode === "pop" || (within.in && e.in && within.in.kind === e.in.kind && Math.abs(within.in.t - e.in.t) < 0.1))) return "";
    if (mode === "reference") {
      if (!e.in || e.in.kind === "there") return "";
      const ease = e.in.ease ? `cubic-bezier(${e.in.ease.join(",")})` : "cubic-bezier(.16,1,.3,1)";
      const ms = Math.max(120, e.in.ms ?? 400);
      if (e.in.kind === "slide") {
        const d = e.in.dir, px = e.in.px ?? 40;
        const [dx, dy] = d === "up" ? [0, px] : d === "down" ? [0, -px] : d === "left" ? [px, 0] : [-px, 0];
        css.push(`[data-el="${e.id}"]{animation:${e.id}k ${ms}ms ${ease} ${e.in.t.toFixed(2)}s both}@keyframes ${e.id}k{0%{opacity:0;transform:translate(${(dx / W) * 100}cqw,${(dy / H) * 100}cqh)}12%{opacity:1}100%{opacity:1;transform:none}}`);
      } else css.push(`[data-el="${e.id}"]{animation:fadeK ${ms}ms ${ease} ${e.in.t.toFixed(2)}s both}`);
      return "";
    }
    const k = rank.get(e.id) ?? 0;
    css.push(`[data-el="${e.id}"]{animation:popK .9s cubic-bezier(.16,1,.3,1) ${(0.15 + k * 0.06).toFixed(2)}s both}`);
    return "";
  };
  const layer = (e: PictureElement, within?: PictureElement): string => {
    const pic = o.pictures[e.id];
    const box = pic?.box ?? e.box;
    // Inside a parent: the box relative to the parent's.
    const [x, y, w, h] = within ? [(box[0] - within.box[0]) / within.box[2], (box[1] - within.box[1]) / within.box[3], box[2] / within.box[2], box[3] / within.box[3]] : box;
    const pos = `left:${pct(x)};top:${pct(y)};width:${pct(w)};height:${pct(h)}`;
    anim(e, within);
    const inner = (kids.get(e.id) ?? []).sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0)).map((c) => layer(c, e)).join("");
    const live = e.type === "text" ? o.texts?.[e.id] : undefined;
    if (live) {
      const size = (e.box[3] * H * 0.78).toFixed(1);
      return `<div class="L t" data-el="${e.id}" style="${pos};color:${e.color};font:${live.weight ?? 600} ${size}px/${(e.box[3] * H).toFixed(1)}px '${esc(live.font ?? "Inter")}',sans-serif">${esc(live.text)}</div>`;
    }
    if (pic) return `<div class="L" data-el="${e.id}" style="${pos}"><img src="${pic.url}" alt="">${inner}</div>`;
    const r = e.radius ? `border-radius:${(e.radius * Math.min(e.box[2] * W, e.box[3] * H)).toFixed(1)}px;` : "";
    return `<div class="L b" data-el="${e.id}" style="${pos};background:${e.color};${r}">${inner}</div>`;
  };
  const top = order.filter((e) => !e.parent || !byId.has(e.parent));
  // Bigger boxes first, so a card is under what lies on it.
  top.sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3]);
  const body = top.map((e) => layer(e)).join("\n");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:${p.background}}
#stage{position:relative;width:${W}px;height:${H}px;container-type:size}
#plate{position:absolute;inset:0;width:100%;height:100%}
.L{position:absolute}.L>img{position:absolute;inset:0;width:100%;height:100%;display:block}
.L.t{white-space:nowrap;display:flex;align-items:center}
@keyframes popK{from{opacity:0;transform:translateY(18px) scale(.96)}to{opacity:1;transform:none}}
@keyframes fadeK{from{opacity:0}to{opacity:1}}
${css.join("\n")}
</style></head><body><div id="stage"><img id="plate" src="${o.plate}" alt="">
${body}
</div></body></html>`;
}
