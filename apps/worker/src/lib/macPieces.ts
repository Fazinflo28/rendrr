// A heavy final made on the user's computer in pieces (as the cloud makes one when its memory runs out): the whole
// edit's sound once, on its own; each piece's picture from the plan cut down to it (windowPlan: only the sources it
// shows, drawn exactly as the whole); then the pieces joined under the one sound, the picture copied. A laptop has far
// less memory than the cloud's container, and one pass of a heavy edit there swaps and crawls.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ffmpegArgs, pickHwEncoder, pickHwHevc, pieceRanges, windowPlan, type FfmpegOpts, type PlanFiles, type RenderPlan, type SourceInfo } from "@rendrr/shared/renderPlan";
import { joinPiecesArgs, piecesList } from "./deliver";
import { filterThreads } from "./ffmpeg";
import type { MacRun } from "./macTask";

/** The encoder options for a computer from what its app reported (its graphics chip's H.264 and HEVC encoders, and
 *  "hevc10" when the HEVC one made a 10-bit picture). Nothing reported: none (the software encoders). */
export function hwOptsFor(have: readonly string[]): Pick<FfmpegOpts, "hwEncoder" | "hwHevc" | "hwHevc10"> {
  const hwEncoder = pickHwEncoder(have), hwHevc = pickHwHevc(have);
  return { ...(hwEncoder ? { hwEncoder } : {}), ...(hwHevc ? { hwHevc, ...(have.includes("hevc10") ? { hwHevc10: true } : {}) } : {}) };
}

/**
 * Why the user's computer gave up was its memory: the system stopped FFmpeg (older apps said "FFmpeg failed (null)"),
 * or it froze (a Mac swapping stops moving). Such a final is made there again in pieces.
 */
export const macRanOutOfRoom = (why: string | null | undefined) => !!why && /stopped by the system|froze at|FFmpeg failed \(null\)|Cannot allocate memory/.test(why);

/** A final made on the user's computer in pieces from the start (lower than the cloud's piecesFirst: less memory). */
export const macPiecesFirst = (kind: string, g: { inputs: number; scalers: number }) => kind === "final" && (g.inputs >= 12 || g.scalers >= 60);

/**
 * The runs for a final in pieces, written for the job's folder `dir` (the pieces' list goes in it). at: which run makes
 * which stretch of the edit (for its progress). Null: the edit is one piece (short), so one pass it is.
 */
export async function macPieceRuns(o: { plan: RenderPlan; files: PlanFiles; source: SourceInfo; dir: string; cpus: number; budgets?: Record<string, number>; gainDb?: number; audioBitrate: string; hw?: Pick<FfmpegOpts, "hwEncoder" | "hwHevc" | "hwHevc10">; parallel?: number }): Promise<{ runs: MacRun[]; at: Map<number, { a: number; b: number }>; count: number; parallel: number } | null> {
  // At the same time (an app that runs a stage's runs together): fewer, longer pieces, a few per run at once, and the
  // computer's threads shared between them. One at a time (older apps, or a heavy edit for memory): 15 s pieces.
  const par = Math.max(1, Math.floor(o.parallel ?? 1));
  const pieces = par > 1 ? pieceRanges(o.plan, parallelEvery(o.plan.outputSeconds, par)) : pieceRanges(o.plan);
  if (pieces.length < 2) return null;
  const runs: MacRun[] = [], at = new Map<number, { a: number; b: number }>(), made: string[] = [];
  const soundPath = join(o.dir, "sound.wav");
  const threads = par > 1 ? Math.max(2, Math.floor(o.cpus / par)) : o.cpus;
  const sa = ffmpegArgs(o.plan, { ...o.files, output: soundPath }, o.source, { threads: 2, inputThreads: par > 1 ? 2 : o.cpus * 2, loudnessGainDb: o.gainDb, sound: "only" });
  // (In a parallel stage the sound run says no length: the stage's progress is the pictures' seconds.)
  runs.push({ args: sa.args, graph: sa.filterGraph, ...(par > 1 ? { stage: 1 } : { seconds: o.plan.outputSeconds }) });
  pieces.forEach((pc, n) => {
    const out = join(o.dir, `piece-${n}.mov`), sub = windowPlan(o.plan, pc.a, pc.b), f = { ...o.files, output: out };
    const opts = { threads, inputThreads: threads * 2, windowBudget: o.budgets, sound: "none" as const, ...(o.hw ?? {}) };
    const a = ffmpegArgs(sub, f, o.source, { ...opts, filterThreads: par > 1 ? 2 : filterThreads(ffmpegArgs(sub, f, o.source, { ...opts, filterThreads: 4 }).filterGraph) });
    at.set(runs.length, pc);
    runs.push({ args: a.args, graph: a.filterGraph, seconds: pc.b - pc.a, ...(par > 1 ? { stage: 1 } : {}) });
    made.push(out);
  });
  const list = join(o.dir, "pieces.txt");
  await writeFile(list, piecesList(made));
  runs.push({ args: joinPiecesArgs(list, o.files.output, o.audioBitrate, soundPath, true) });
  return { runs, at, count: pieces.length, parallel: par };
}

/** Piece length for runs at once: about three pieces per run (so a slow piece is balanced by the others), never under
 *  20 s (each piece starts its graph again), and never so many that a task passes 120 runs. */
export const parallelEvery = (seconds: number, par: number) => Math.max(20, seconds / (par * 3), seconds / 118);

/**
 * How many pieces a computer makes at once: about one per 4 threads, 2 to 4 (its video chip and memory are shared),
 * 2 at most above 1440p (4K frames are big). 1: one pass (an app that runs one at a time, a short edit, or too few
 * threads to gain).
 */
export function macParallel(o: { have: readonly string[]; cpus: number; seconds: number; width: number; height: number }): number {
  if (!o.have.includes("parallel-runs") || o.cpus < 6 || o.seconds < 40) return 1;
  const n = Math.max(2, Math.min(4, Math.floor(o.cpus / 4)));
  return o.width * o.height > 4e6 ? Math.min(2, n) : n;
}
