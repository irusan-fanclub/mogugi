// characterInfo.ts — rows of the equipment tab's character-info column (pure; no Vue).
import type { ownerPanel, ownerProfile } from '@/protocols';
import { ARCANA_NAMES } from './arcanaTable';
import {
    AWAKENING_LEVEL_EXP, CLASS_LEVEL_EXP, GRANDMASTER_TITLE_BY_TALENT, TALENT_NAMES, TITLE_NAMES,
} from './characterInfo.gen';

export type Race = 'human' | 'elf' | 'giant';
const RACE_NAMES: Record<Race, string> = { human: '人類', elf: '精靈', giant: '巨人' };
const ARCANA_COUNT: Record<Race, number> = { human: 10, elf: 9, giant: 9 };

export const MAX_LEVEL = 200;
export const MAX_CUMULATED = 40000;
export const MAX_ARCANA_LEVEL = 50;
export const MAX_SYNC_LEVEL = 10;
const NO_GRANDMASTER = 255;
const DASH = '—';

/** CType is a player Race.xml id: 8000-8002 giant, 9000-9002 elf, 10000-10002 human. */
export function raceOf(charType: number): Race | null {
    if (charType >= 8000 && charType <= 8002) return 'giant';
    if (charType >= 9000 && charType <= 9002) return 'elf';
    if (charType >= 10000 && charType <= 10002) return 'human';
    return null;
}

/** Arcana level 1..50 from the accumulated exp (ClassLevelList thresholds). */
export function arcanaLevelOf(exp: number): number {
    return levelFor(exp, CLASS_LEVEL_EXP);
}

/** Arcana awakening level from the awakening exp. */
export function awakeningLevelOf(exp: number): number {
    return levelFor(exp, AWAKENING_LEVEL_EXP);
}

function levelFor(exp: number, thresholds: number[]): number {
    let level = 1;
    for (const need of thresholds) {
        if (exp < need) break;
        level++;
    }
    return level;
}

export type CombatTalent = { id: number; name: string };
// The twelve combat talents, in display order. Giants cannot learn the bow, elves the lance.
const COMBAT_TALENTS: (CombatTalent & { not?: Race })[] = [
    { id: 1, name: '近戰' }, { id: 3, name: '弓術', not: 'giant' }, { id: 2, name: '魔法' },
    { id: 5, name: '戰鬥鍊金術' }, { id: 8, name: '人偶' }, { id: 6, name: '武鬥' },
    { id: 9, name: '騎槍', not: 'elf' }, { id: 10, name: '祝福' }, { id: 7, name: '音樂' },
    { id: 17, name: '雙槍' }, { id: 18, name: '忍者' }, { id: 19, name: '闇夜鎖鏈' },
];

export function combatTalentsFor(race: Race): CombatTalent[] {
    return COMBAT_TALENTS.filter(t => t.not !== race);
}

function talentName(id: number): string {
    return TALENT_NAMES[id] ?? `#${id}`;
}

const titleName = (id: number): string => id ? (TITLE_NAMES[id] ?? `#${id}`) : '無';

export type InfoState = 'plain' | 'ok' | 'short';
export type InfoRow = {
    label: string;
    value: string;
    state: InfoState;
    /** What is still lacking, shown on a line of its own under the row. */
    missing?: string;
};

/** The farm record of the local character; `at` is unix seconds. */
export type FarmRecord = {
    recorded: boolean; count: number; at: number;
    items: { facilityId: number; metadata: string }[];
};

export type CharacterInfoInput = {
    name: string;
    panel: ownerPanel | null;
    profile: ownerProfile | null;
};

const plain = (label: string, value: string | null): InfoRow =>
    ({ label, value: value ?? DASH, state: 'plain' });

// "n/max" coloured by whether n reached the cap; a missing n is a plain dash.
function capped(label: string, n: number | null, max: number, fmt: (v: number) => string = String): InfoRow {
    if (n === null) return plain(label, null);
    return { label, value: `${fmt(n)}/${fmt(max)}`, state: n >= max ? 'ok' : 'short' };
}

const thousands = (v: number) => v.toLocaleString('en-US');

/** Null until some snapshot data exists, so the caller can show the empty hint. */
export function buildCharacterInfo(input: CharacterInfoInput): InfoRow[] | null {
    const { name, panel, profile } = input;
    if (!panel && !profile) return null;

    const race = panel ? raceOf(panel.charType) : null;
    const titles = profile?.titles ?? null;
    const talent = profile?.talent ?? null;
    const multi = profile?.multiClass ?? null;
    const level = panel && panel.level > 0 ? panel.level : null;

    const current = multi?.currentClassId ? multi.classes.find(c => c.classId === multi.currentClassId) : undefined;
    const arcanaTotal = multi ? multi.classes.reduce((s, c) => s + arcanaLevelOf(c.exp), 0) : null;

    const awakening = current?.awakeningExp;

    return [
        plain('角色名稱', name || null),
        plain('種族', race && RACE_NAMES[race]),
        plain('稱號', titles && titleName(titles.titleId)),
        plain('第二稱號', titles && titleName(titles.optionTitleId)),
        plain('當前秘法', multi && (multi.currentClassId ? (ARCANA_NAMES[multi.currentClassId] ?? `#${multi.currentClassId}`) : '無')),
        capped('當前秘法等級', current ? arcanaLevelOf(current.exp) : null, MAX_ARCANA_LEVEL),
        capped('秘法同步等級', current ? current.arcanaLevel : null, MAX_SYNC_LEVEL),
        capped('秘法覺醒等級', awakening === undefined ? null : awakeningLevelOf(awakening), AWAKENING_LEVEL_EXP.length + 1),
        capped('秘法綜合等級', race && arcanaTotal !== null ? arcanaTotal : null, race ? ARCANA_COUNT[race] * MAX_ARCANA_LEVEL : 0),
        plain('當前一代宗師', talent && (talent.grandmasterTalentId === NO_GRANDMASTER ? '無' : talentName(talent.grandmasterTalentId))),
        masteryRow(race, talent),
        capped('角色等級', level, MAX_LEVEL),
        capped('累積等級', level && panel ? panel.cumulatedLevel + level : null, MAX_CUMULATED, thousands),
    ];
}

/** Text of the farm items entry; `hint` says how to get a missing record. */
export function farmText(farm: FarmRecord | null): { value: string; hint?: string; state: InfoState } {
    if (!farm) return { value: DASH, state: 'plain' };
    if (!farm.recorded) return { value: '未記錄', hint: '進一次自己的農場就會記錄', state: 'short' };
    const d = new Date(farm.at * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const when = `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return { value: `已記錄 ${farm.count} 件（${when}）`, state: 'ok' };
}

function masteryRow(race: Race | null, talent: ownerProfile['talent']): InfoRow {
    const label = '一代宗師戰鬥才能';
    if (!race || !talent) return plain(label, null);
    const owned = new Set(talent.ownedTitleIds);
    // Owning a talent's 一代宗師 title means that talent reached level 16.
    const all = combatTalentsFor(race);
    const lacking = all.filter(t => !owned.has(GRANDMASTER_TITLE_BY_TALENT[t.id]));
    const row: InfoRow = {
        label, value: `${all.length - lacking.length}/${all.length}`, state: lacking.length ? 'short' : 'ok',
    };
    if (lacking.length) row.missing = lacking.map(t => t.name).join('、');
    return row;
}

const RANK_LABELS = ['練習', 'F', 'E', 'D', 'C', 'B', 'A', '9', '8', '7', '6', '5', '4', '3', '2', '1', '1 段', '2 段', '3 段'];

/** Raw rank from the snapshot: 0 practice, 1-15 = F..1, 16-18 = 1-3 段. */
export function skillRankLabel(rank: number): string {
    return RANK_LABELS[rank] ?? `#${rank}`;
}
