import { createHmac } from "node:crypto";

/**
 * The secret sent to the API with each tool call: INTERNAL_API_SECRET; until it is set on this service, the one worked
 * out from the old Clerk secret key, which the API holds too (no longer used for logins, only a shared seed here).
 * Worked out as packages/core/src/crypto.ts internalSecretFromSeed does.
 */
export const internalSecretFromSeed = (seed: string) => createHmac("sha256", seed).update("rendrr-internal-api-v1").digest("hex");
export const internalSecret = () => process.env.INTERNAL_API_SECRET || (process.env.CLERK_SECRET_KEY ? internalSecretFromSeed(process.env.CLERK_SECRET_KEY) : "");
