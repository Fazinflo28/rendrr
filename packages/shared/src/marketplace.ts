// The template marketplace: published videos (Explore's Community side) that others use as templates. Free ones go
// straight into a library; a creator can set any price on theirs. Rendrr keeps 15% of each sale, payment fees
// included, and the creator keeps 85%. A creator's earnings collect in their Rendrr balance and go to their bank once
// it is over $50. Paid checkout and payouts stay off until a payment provider is connected (MARKETPLACE_PAYMENTS=on).
import { z } from "zod";

export const MARKET_CREATOR_SHARE = 0.85;
export const MARKET_RENDRR_SHARE = 0.15;
export const MARKET_PAYOUT_MIN_CENTS = 5000;
/** A sanity cap so a typo cannot list a template for millions. */
export const MARKET_PRICE_MAX_CENTS = 1_000_000;

/** What the creator keeps from one sale, in cents (Rendrr's 15% rounded in Rendrr's favour, never below 0). */
export const creatorCut = (priceCents: number) => Math.max(0, Math.floor(Math.max(0, priceCents) * MARKET_CREATOR_SHARE));
export const rendrrCut = (priceCents: number) => Math.max(0, Math.max(0, priceCents) - creatorCut(priceCents));

/** "$12", "$12.50", or "Free". */
export function fmtPrice(cents: number) {
  if (!cents || cents <= 0) return "Free";
  const d = cents / 100;
  return "$" + (Number.isInteger(d) ? d.toLocaleString("en-US") : d.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
}

export const PriceInput = z.object({
  priceCents: z.number({ invalid_type_error: "Enter a price in cents." }).int("Use whole cents.").min(0, "A price cannot be below 0.")
    .max(MARKET_PRICE_MAX_CENTS, "The highest price is $10,000."),
});
