// What multiplies the finished damage apart from the extra damage: that these do is what the user says of the game.
// The battle service is a condition (bonuses.js); here are the two that are on items.
import { ITEM_KEYS } from './keys.js';
import { parseMeta } from './meta.js';

/** itemDB.xml, dagda_rate="0.05". The gamedata tables do not have this item at all. No code with it worn was seen yet. */
export const DAGDA = { id: 85629, name: '達可達的強力威光', percent: 5 };
export const ARTISAN = '工匠額外傷害';
/** FL_ItemDurationCondition.xml, FL_BonusDamage index 0: the only index. Not in gamedata. */
const ARTISAN_PERCENT = 3;

const YEAR_1_TO_1970 = 62135596800000;
const TAIWAN = 8 * 3600000;

/**
 * { percent, until: 'YYYY-MM-DD hh:mm' in Taiwan, active } or null. The key stays on the weapon after its time, when the bonus is
 * gone (the user, of the game). Seen on the main hand only. active is null when the code does not say when it was made.
 */
export function artisanDamage(item, capturedAt) {
  const time = Number(parseMeta(item?.metadata, ITEM_KEYS).FL_BonusDamage0);
  if (!(time > YEAR_1_TO_1970)) return null;
  const local = time - YEAR_1_TO_1970;
  const now = Date.parse(capturedAt);
  return { percent: ARTISAN_PERCENT, until: new Date(local).toISOString().slice(0, 16).replace('T', ' '), active: Number.isNaN(now) ? null : now < local - TAIWAN };
}

/** All of them together: 1.0923 for 3, 5 and 1. */
export const finalTotal = (list) => list.reduce((n, f) => n * (1 + f.percent / 100), 1);
export const finalTotalText = (list) => `×${Math.round(finalTotal(list) * 10000) / 10000}`;
