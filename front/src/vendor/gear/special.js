// Special upgrades of weapons. The client only has the level (ItemEnhanceCommon.xml names the effects without values), so the
// figures are those of https://wiki.mabinogiworld.com/view/Special_Upgrade (North America). Only R7 of two-handed weapons, 74%,
// was checked against the game; the wiki itself calls its S figures out of date.
import { ITEM_KEYS } from './keys.js';
import { parseMeta } from './meta.js';

const TYPE = { __proto__: null, 512: 'S', 1024: 'R' };
const ONE_HAND = [4, 11, 18, 26, 34, 42, 50, 60];
const TWO_HAND = [6, 16, 26, 38, 50, 62, 74, 89];
/** Critical damage % of level 1 and up, by enhance_type_r. 304 to 306 (hurricane cylinder, instruments, healing wands) raise something else. */
const R = { __proto__: null, 301: ONE_HAND, 302: TWO_HAND, 303: TWO_HAND };

const damage = (rows) => rows.map(([attackMin, attackMax, extraDamage]) => ({ attackMin, attackMax, extraDamage }));
const magic = (rows) => rows.map(([magicAttack, extraDamage]) => ({ magicAttack, extraDamage }));
/** By enhance_type_s; cylinders, instruments and healing wands (205 and up) are left out: the wiki has gaps there. */
const S = {
  __proto__: null,
  201: damage([[30, 60, 2], [35, 70, 2], [40, 80, 3], [45, 90, 3], [50, 100, 4], [55, 110, 4], [60, 120, 5]]),
  202: damage([[40, 80, 2], [45, 90, 2], [50, 100, 3], [55, 110, 3], [60, 120, 4], [65, 130, 5], [70, 140, 6]]),
  203: damage([[25, 50, 2], [30, 60, 3], [35, 70, 4], [45, 90, 5], [55, 110, 6], [65, 130, 7], [78, 155, 9]]),
  204: magic([[90, 2], [105, 3], [125, 4], [155, 5], [190, 6], [230, 7], [270, 9], [310, 10]]),
};

// 'enhance_type_s enhance_type_r' of the item table (tw v175): which weapons share a column. 0 is none.
const GROUPS = {
  '0 301': '150203-150204 150301-150308 150315 150317 152001-152002 153019 153035',
  '0 302': '150102-150103',
  '0 303': '150002-150006 150313 150316 150402 150503 150601-150609 150701 150801-150803 151001-151008 152101-152111 153007-153008 '
    + '153010-153018 153020-153021 153023-153034 153036-153040',
  '0 304': '153009',
  '0 305': '153022',
  '201 0': '140203-140204 140301-140308 140315 140317 142001-142002 143019 143035',
  '201 301': '40813 40866-40867 40873 40940-40965 41103-41104 41180-41181 41183 41203 41301-41302 41312 41333 41361 41400 41415 41449 41490 '
    + '41562 41565 41584 41612 44035 45142 45154 46081 46118 1000001-1000003 1000005-1000014 1000016-1000099 1010053-1010101',
  '202 0': '140102-140103',
  '202 302': '40869 40875 41182 41310 44034 1020002-1020025',
  '203 0': '110000 140001-140006 140313 140316 140402 140503 140601-140609 140701 140801-140803 142101-142111 143016-143018 143021 '
    + '143023-143026 143031-143034 143036-143037 143040',
  '203 301': '40656-40657 40715-40716 40814-40815 41368 41486 41561 41634 41645 44048 1040001-1040002 1040005',
  '203 303': '30055 40181-40182 40239 40494-40495 40666 40842-40843 40868 40870 40874 40876 40880-40886 41184 41187 41202 41205-41231 41233 '
    + '41309 41315-41328 41334-41339 41359-41360 41363-41366 41369-41398 41402-41405 41417-41422 41431 41439-41441 41451-41470 '
    + '41475-41477 41480-41485 41491-41494 41559-41560 41563 41566-41568 41585 41587-41591 41593-41611 41613-41614 41636-41641 41653 '
    + '41655 44037-44044 44049-44051 45140-45141 45144 45147-45148 45152-45153 45156-45159 46078 46084-46086 46116-46117 46120-46127 '
    + '1000004 1000015 1030000-1030002 1040003 1040006-1040125 1070000-1070034 1090028 1200007-1200093 1210001-1210011 '
    + '1210052-1210085 1220000-1220051 1250000-1250061 1260000-1260043 1270000-1270050 1280000-1280032 1290000-1290039',
  '204 0': '141001-141008 143020 143027-143030 143038',
  '204 303': '40877-40879 40887 41201 41308 41313-41314 41362 41401 41416 41425 41436 41450 41543-41558 41581 41586 41635 41652 41654 41662 '
    + '44052 45143 45155 46082-46083 46119 1050000-1050064 1090000-1090027 1090029-1090038 1230001-1230101 1790001',
  '205 0': '143007 143012',
  '205 303': '40872 41357 45136 45150 46114',
  '206 0': '143010 143014-143015',
  '206 303': '41358 45138-45139 45151 46115',
  '207 0': '143008 143013',
  '207 303': '40770 45137 45164',
  '208 0': '143009',
  '208 304': '40772 41185 45165',
  '209 0': '143039',
  '210 303': '41232 41473 41478 41592 1060001-1060031',
  '211 0': '143022',
  '211 305': '45145 1080048-1080065',
  '212 306': '1650001-1650006',
};
const RANGES = Object.entries(GROUPS).flatMap(([group, ids]) => {
  const [s, r] = group.split(' ').map(Number);
  return ids.split(' ').map((range) => { const [from, to = from] = range.split('-').map(Number); return { from, to, s, r }; });
});

/**
 * The special upgrade of an item, or null: { type: 'R' | 'S' | null, level, label, effects, known }.
 * known is false when there is no figure for this weapon and level, or the type cannot be told; effects is empty then.
 * special of the code comes first: some items have a level but no type in their metadata.
 */
export function specialUpgrade(item) {
  const meta = parseMeta(item.metadata, ITEM_KEYS);
  const { type: code, level } = item.special ?? { type: Number(meta.EHTY), level: Number(meta.EHLV) };
  if (!level || code === 256) return null;
  const type = TYPE[code] ?? null;
  const group = RANGES.find(({ from, to }) => item.id >= from && item.id <= to);
  const critDamage = type === 'R' ? R[group?.r]?.[level - 1] : undefined;
  const stats = type === 'S' ? S[group?.s]?.[level - 1] : critDamage && { critDamage };
  return { type, level, label: `${type ?? '類型不明 '}${level}`, effects: Object.entries(stats ?? {}).map(([stat, value]) => ({ stat, value })), known: Boolean(stats) };
}
