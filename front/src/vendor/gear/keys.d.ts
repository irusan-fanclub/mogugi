export const ITEM_KEYS: RegExp;
export const TOTEM_KEYS: RegExp;
export const FARM_KEYS: RegExp;
export const CONDITION_KEYS: Record<number, RegExp | undefined>;
/** Item fields left out of the extra equipment sets. */
export const EXTRA_ITEM_UNUSED: string[];
/** The metadata rule of a code, its metaRule. */
export const META_RULE: number;
/** The metadata of an item or a totem as it goes into a code: numbers, and the listed texts. */
export function trimItemMeta(text: string): string;
/** Only the listed keys, with values of the right form. */
export function trimMeta(text: string, keys: RegExp): string;
