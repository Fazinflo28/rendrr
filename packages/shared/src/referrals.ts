// Refer and earn, and the creator program: the numbers and the inputs the API and the web app share.
//
// Refer and earn: every account has an 8-character code (letters and numbers). A friend who signs up with it gets
// their first month of Editor Pro free; the referrer earns $5 once that friend's first paid bill goes through. No cap.
// Creator program: videos that fully mention and promote Rendrr, sent in sets of 5. A set pays $5 a video ($25) only
// when every one of its 5 videos has 10,000 views or more. Follower counts do not matter, and any kind of video counts.
import { z } from "zod";

export const REFERRAL_CODE_LENGTH = 8;
/** Letters and numbers, without the ones that read alike (0 O, 1 I). */
export const REFERRAL_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const REFERRAL_REWARD_CENTS = 500;
export const REFERRAL_FREE_DAYS = 30;
/** A code can be added to an account this many days after it was made (and only before it ever paid). */
export const REFERRAL_CLAIM_DAYS = 30;

export const CREATOR_BATCH_SIZE = 5;
export const CREATOR_PER_VIDEO_CENTS = 500;
export const CREATOR_MIN_VIEWS = 10_000;
export const CREATOR_BATCH_CENTS = CREATOR_BATCH_SIZE * CREATOR_PER_VIDEO_CENTS;

export const normalReferralCode = (s: string) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
export const ReferralCodeInput = z.object({ code: z.string().trim().min(1, "Enter a referral code.").max(40).transform(normalReferralCode).refine((c) => c.length === REFERRAL_CODE_LENGTH, "A referral code is 8 letters and numbers.") });

export const CREATOR_PLATFORMS = ["youtube", "instagram", "tiktok", "x", "facebook", "linkedin", "other"] as const;
export type CreatorPlatform = (typeof CREATOR_PLATFORMS)[number];

/** A video link as one form (so the same video is not sent twice): https, host without www, no tracking. */
export function normalVideoUrl(raw: string): { url: string; platform: CreatorPlatform } | null {
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : "https://" + raw.trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, "");
  const platform: CreatorPlatform = /(^|\.)(youtube\.com|youtu\.be)$/.test(host) ? "youtube" : /(^|\.)instagram\.com$/.test(host) ? "instagram"
    : /(^|\.)tiktok\.com$/.test(host) ? "tiktok" : /(^|\.)(x\.com|twitter\.com)$/.test(host) ? "x" : /(^|\.)(facebook\.com|fb\.watch)$/.test(host) ? "facebook"
    : /(^|\.)linkedin\.com$/.test(host) ? "linkedin" : "other";
  const keep = new URLSearchParams();
  if (platform === "youtube" && u.searchParams.get("v")) keep.set("v", u.searchParams.get("v")!);
  const q = keep.toString();
  return { url: `https://${host}${u.pathname.replace(/\/+$/, "") || ""}${q ? "?" + q : ""}`, platform };
}

export const CreatorVideoInput = z.object({ url: z.string().trim().min(4, "Paste the video's link.").max(500) });
export const PayoutToInput = z.object({ to: z.string().trim().max(200) });
export const AdminCreatorVideoPatch = z.object({ views: z.number().int().min(0).max(2_000_000_000).nullable().optional(), promotes: z.boolean().nullable().optional() }).strict();
export const AdminBatchDecision = z.object({ decision: z.enum(["approve", "reject", "return"]), note: z.string().trim().max(500).optional() }).strict();
export const AdminPayoutInput = z.object({ method: z.string().trim().max(200).optional(), note: z.string().trim().max(500).optional() }).strict();
