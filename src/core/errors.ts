/** Converts an unknown thrown value into a readable message. */
export const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));
