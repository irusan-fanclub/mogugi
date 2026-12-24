export const ITEM_KEYS: RegExp;
export const TOTEM_KEYS: RegExp;
export const FARM_KEYS: RegExp;
export const CONDITION_KEYS: Record<number, RegExp | undefined>;
/** Item fields left out of the extra equipment sets. */
export const EXTRA_ITEM_UNUSED: string[];
/** Only the listed keys, with values of the right form. */
export function trimMeta(text: string, keys: RegExp): string;
