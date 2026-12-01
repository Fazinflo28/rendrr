/** The secret sent to the API with each tool call: INTERNAL_API_SECRET (the API holds the same one). */
export const internalSecret = () => process.env.INTERNAL_API_SECRET || "";
