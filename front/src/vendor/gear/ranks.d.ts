/** { id: rank } grouped as { rank: [first id, step, ...] }; ranks that do not fit are returned unchanged. */
export function packRanks(ranks: Record<string, number>): Record<string, number | number[]>;
