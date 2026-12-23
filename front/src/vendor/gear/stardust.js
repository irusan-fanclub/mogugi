// The stardust: what the detail panel shows of it. Nothing of it changes a stat or the rate of an arcana skill.
// Effects 6 to 15 and the damage by grade are only in the client's OptionWeapon.xml (tw v171, the same in v175), not in gamedata.

const NAMES = ['爆破', '閃焰', '疾風', '追逐者', '籠罩'];
/** The effects with a switch. */
export const SWITCHED = [1, 2, 5];
const FIRST_SKILL = 58100; // effects 1 to 5 are the skills 58100 to 58104, whose ranks are the levels

// [text, unit, figure of levels 1 to 10], in the order of the effects from 6 on.
const STEPS = [
  [['爆破發動機率增加', '%', [7, 8, 9, 10, 11, 12, 13, 14, 15, 16]]],
  [['閃焰發動機率增加', '%', [7, 8, 9, 10, 11, 12, 13, 14, 15, 16]]],
  [['疾風冷卻時間減少', ' 秒', [2, 4, 6, 8, 10, 12, 14, 16, 18, 20]], ['額外效果發動率增加', '%', [0.7, 0.9, 1.1, 1.3, 1.5, 1.8, 2, 2.2, 2.5, 2.8]]],
  [['追逐者持續傷害增加', '', [560, 595, 630, 665, 700, 735, 770, 805, 840, 910]], ['追逐者冷卻時間減少', ' 秒', [10, 12, 14, 16, 18, 20, 22, 24, 26, 30]]],
  [['籠罩持續時間增加', ' 秒', [1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2, 2.1, 2.2, 2.5]], ['籠罩傷害反射率增加', '%', [42, 49, 56, 63, 70, 84, 98, 112, 126, 140]]],
  [['爆破傷害增加', '%', [15, 16, 17, 18, 19, 20, 21, 22, 23, 25]]],
  [['閃焰傷害增加', '%', [15, 16, 17, 18, 19, 20, 21, 22, 23, 25]]],
  [['疾風傷害增加', '', [910, 1190, 1470, 1750, 2100, 2450, 2800, 3150, 3500, 4200]], ['疾風反擊距離增加', ' 公尺', [2.8, 3.1, 3.4, 3.7, 4, 4.3, 4.6, 4.9, 5.2, 5.5]]],
  [['追逐者效果範圍增加', ' 公尺', [2.1, 2.1, 2.45, 2.45, 2.8, 2.8, 3.15, 3.15, 3.5, 4.2]], ['追逐者最終攻擊傷害增加', '', [1050, 1120, 1190, 1260, 1330, 1400, 1470, 1540, 1610, 1750]]],
  [['籠罩發動機率增加', '%', [2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 7]], ['籠罩被擊傷害減少率增加', '%', [35, 37, 40, 43, 46, 49, 52, 55, 58, 62]]],
];

/** DamageRate of the grade. */
export const gradeDamage = (grade) => (grade >= 15 ? 1.2 : grade >= 11 ? 1.1 : grade >= 6 ? 1.05 : 1);

/** [{ id, name, level, text }] of the effects that are open. text: what it does at its level, null when it does nothing or is not known. */
export function supportList({ levels = [] }, data) {
  return levels.map((level, i) => {
    const basic = NAMES[i % 5];
    if (i < 5) {
      const text = level ? data.rank(FIRST_SKILL + i, level, 'base')?.effect_description : null;
      return { id: i + 1, name: data.skills[FIRST_SKILL + i]?.local_name ?? basic, level, text: text ? text.replaceAll('\\n', '、') : null };
    }
    const text = level ? STEPS[i - 5].map(([what, unit, by]) => `${what} ${by[level - 1]}${unit}`).join('、') : null;
    return { id: i + 1, name: `${i < 10 ? '智慧' : '動力'}${basic}`, level, text };
  });
}
