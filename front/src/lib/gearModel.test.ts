import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    adaptRows, blankModel, gearModel, isDimmed, loadGearTables, REWORDED, unreadSources, type GearRow,
} from './gearModel';
import { type GearInput } from './gearCode';
import { MabiDB } from '@/mabidb';
import { query } from '@/lib/sqliteDb';
import { TABLES, buildGearData } from '@/vendor/gear/data.js';
import type { ownerEquipmentItem, ownerPanel, ownerProfile } from '@/protocols';
import code from '@/vendor/gear/fixture/code.txt?raw';
import fixtureTables from '@/vendor/gear/fixture/tables.json?raw';
import expected from '@/vendor/gear/fixture/expected.json?raw';

vi.mock('@/lib/sqliteDb', () => ({ openSqliteDb: vi.fn(async () => {}), query: vi.fn() }));

async function inflateToText(base64url: string): Promise<string> {
    const bin = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).text();
}

const input = (over: Partial<GearInput> = {}): GearInput => ({
    name: 'x', panel: null, profile: null, equipment: [], totems: null, magicCircles: null, farm: null, conditions: null,
    version: 'v1', now: new Date(2026, 0, 1),
    ...over,
});

const worn = (pocket: number, id = 1): ownerEquipmentItem => ({
    pocket, eid: `e${pocket}`, item: { id, attackMax: 10 } as ownerEquipmentItem['item'],
});

const emptyData = () => ({ data: buildGearData({}) });
const rowsOf = (model: ReturnType<typeof gearModel>) => model.groups.flatMap(g => g.rows);
const group = (model: ReturnType<typeof gearModel>, id: string) => model.groups.find(g => g.id === id)!;

/** talent_title has talent_id2 NULL for a single-talent title; NULL columns must not get through. */
const DB_ROWS: Record<string, Record<string, unknown>[]> = {
    gd_talent: [{ talent_id: 1, local_name: '近距離戰鬥' }],
    gd_talent_title: [{ talent_title_id: 10116, talent_id1: 1, talent_level1: 16, talent_id2: null, local_name: '' }],
    gd_talent_level_bonus: [{ talent_id: 1, talent_level: 16, race_mask: 7, bonus: ': : SetParamOnEquip(Str, +130);' }],
};

/** Every table has one row except those in `missing`. */
function fakeQuery(missing: string[] = []) {
    vi.mocked(query).mockImplementation((sql: string) => {
        if (sql.includes('FROM meta')) return [{ value: '17502' }];
        const name = /FROM (\w+)/.exec(sql)![1]!;
        if (missing.includes(name)) throw new Error(`no such table: ${name}`);
        return (DB_ROWS[name] ?? [{ unused: 1 }]).map(r => ({ ...r }));
    });
}

const newDb = () => new MabiDB('tw', 'zh');

beforeEach(() => {
    vi.mocked(query).mockReset();
    fakeQuery();
});

const vendored = import.meta.glob<string>('@/vendor/gear/*.js', { query: '?raw', import: 'default', eager: true });

describe('texts about a pasted code', () => {
    it('are all reworded: the vendored source has no other one', () => {
        expect(Object.keys(vendored).length).toBeGreaterThan(0);
        for (const [file, source] of Object.entries(vendored)) {
            // Vendored for its number format only (circles.js); none of its texts is shown.
            if (file.endsWith('/detail.js')) continue;
            const code = source.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '');
            const rest = Object.keys(REWORDED).reduce((text, known) => text.split(`'${known}'`).join(''), code);
            expect(rest.split('\n').filter(line => line.includes('代碼')), file).toEqual([]);
        }
    });

    it('speak of the packets instead', () => {
        // Dexterity makes the converted group list the armor pierce the server sends.
        const parts = (pierce?: number[]) => ({ dex: [100, 0, 0, 0, 0, 0], armorPierce: pierce });
        const texts = (pierce?: number[]) => {
            const panel = { charType: 10001, parts: parts(pierce) } as unknown as ownerPanel;
            const model = gearModel(input({ panel }), emptyData(), 0);
            return [...model.groups.map(g => g.label), ...rowsOf(model).flatMap(r => [r.label, r.name])];
        };
        expect(texts()).toContain('沒讀到，當作 0');
        expect([...texts([3]), ...texts()].filter(t => t?.includes('代碼'))).toEqual([]);
    });
});

describe('MabiDB gear tables', () => {
    it('leaves out NULL and empty columns', async () => {
        expect(await newDb().getGearTable('talent_title'))
            .toEqual([{ talent_title_id: 10116, talent_id1: 1, talent_level1: 16 }]);
        expect(query).toHaveBeenCalledWith('SELECT * FROM gd_talent_title');
    });

    it('rejects a table without rows', async () => {
        vi.mocked(query).mockReturnValue([]);
        await expect(newDb().getGearTable('title')).rejects.toThrow('gd_title');
    });

    it('reads the game version, or null', async () => {
        expect(await newDb().getGameVersion()).toBe('17502');
        vi.mocked(query).mockReturnValue([]);
        expect(await newDb().getGameVersion()).toBeNull();
    });
});

describe('loadGearTables', () => {
    it('loads once, also for concurrent callers', async () => {
        const db = newDb();
        const [a, b] = await Promise.all([loadGearTables(db), loadGearTables(db)]);
        expect(a).toBe(b);
        expect(a.failed).toEqual([]);
        expect(a.version).toBe('17502');
        const calls = vi.mocked(query).mock.calls.length;
        expect(await loadGearTables(db)).toBe(a);
        expect(query).toHaveBeenCalledTimes(calls);
    });

    it('lists a missing table, still computes the rest, and tries again', async () => {
        fakeQuery(['gd_title']);
        const db = newDb();
        const tables = await loadGearTables(db);
        expect(tables.failed).toEqual(['title']);
        expect(tables.data.talents[1]?.local_name).toBe('近距離戰鬥');
        fakeQuery();
        expect((await loadGearTables(db)).failed).toEqual([]);
    });

    it('resolves with every table failed when building the data throws, and tries again', async () => {
        const db = { getGearTable: vi.fn(async () => [null] as any[]), getGameVersion: async () => '1' };
        const tables = await loadGearTables(db);
        expect(tables).toMatchObject({ failed: TABLES, version: null });
        expect(tables.data.names).toEqual({});
        db.getGearTable.mockResolvedValue([{ unused: 1 }]);
        expect(await loadGearTables(db)).toMatchObject({ failed: [], version: '1' });
    });

    it('does not reject when the database cannot be opened', async () => {
        vi.mocked(query).mockImplementation(() => { throw new Error('sqliteDb: not open'); });
        const tables = await loadGearTables(newDb());
        expect(tables.failed).toEqual(TABLES);
        expect(tables.version).toBeNull();
    });
});

describe('gearModel', () => {
    it('gives unknown attributes without a panel and profile', () => {
        const model = gearModel(input(), emptyData(), 0);
        for (const key of ['str', 'int', 'dex', 'will', 'luck'] as const) expect(model.totals[key].value).toBeNull();
    });

    it('gives unknown attributes with a panel without parts', () => {
        const panel = { charType: 10001 } as unknown as ownerPanel;
        const model = gearModel(input({ panel }), emptyData(), 0);
        for (const key of ['str', 'int', 'dex', 'will', 'luck'] as const) {
            expect(model.totals[key].value, key).toBeNull();
            expect(model.unclassified[key], key).toBeNull();
        }
    });

    it('adds the talent bonus to the base', async () => {
        const panel = { charType: 10001, parts: { str: [100, 0, 0, 0, 0] } } as unknown as ownerPanel;
        const profile = { talent: { ownedTitleIds: [10116] } } as unknown as ownerProfile;
        const model = gearModel(input({ panel, profile }), await loadGearTables(newDb()), 0);
        expect(model.totals.str.value).toBe(230);
        expect(model.totals.str).not.toHaveProperty('base');
        expect(group(model, 'talent').rows[0]).toMatchObject({ key: 'talent:0', label: 'Lv.16', name: '近距離戰鬥', stats: { str: 130 } });
    });

    it('uses weapon set I for 0 and II for 1', () => {
        const equipment = [worn(10, 1), worn(11, 2)];
        const main = (set: 0 | 1) => group(gearModel(input({ equipment }), emptyData(), set), 'weapon').rows[0]!;
        expect(main(0)).toMatchObject({ key: 'p:10', pocket: 10, itemId: 1, name: null, unmapped: 0 });
        expect(main(1)).toMatchObject({ key: 'p:11', pocket: 11, itemId: 2 });
    });

    it('keeps row keys unique, and suffixes a second row on a pocket', () => {
        const profile = { egoWeapons: [{ eid: 'e10', type: 15, options: '101:5' }] } as unknown as ownerProfile;
        const model = gearModel(input({ equipment: [worn(10)], profile }), emptyData(), 0);
        const keys = rowsOf(model).map(r => r.key);
        expect(new Set(keys).size).toBe(keys.length);
        expect(group(model, 'weapon').rows.map(r => r.key)).toEqual(['p:10', 'p:14', 'p:10:2']);
        expect(group(model, 'ogham').rows.map(r => r.key)).toEqual([1, 2, 3, 4, 5].map(n => `ogham:${n}`));
    });

    it('keys an empty slot by the pocket the board shows', () => {
        const keys = (set: 0 | 1, id: string) => group(gearModel(input(), emptyData(), set), id).rows.map(r => r.key);
        expect(keys(0, 'weapon')).toEqual(['p:10', 'p:14']);
        expect(keys(1, 'weapon')).toEqual(['p:11', 'p:13']);
        expect(keys(0, 'armour')).toEqual([8, 5, 6, 7, 9, 16, 17].map(p => `p:${p}`));
        expect(keys(0, 'aura')).toEqual(['p:51', 'p:54']);
    });

    it('marks a farm row that a better model overrides', () => {
        const row = (over: { covered?: boolean }) => ({ label: '農場', name: '示範模型', stats: {}, ...over });
        const rows = adaptRows({
            id: 'farm', name: '農場物品', sum: {},
            rows: [row({}), row({ covered: true })],
        }, new Map(), [], []);
        expect(rows.map(r => r.covered)).toEqual([false, true]);
    });

    it('keys a totem by its eid, skipping the ones that give nothing', () => {
        const totems = [['t1', ''], ['t2', 'ISBSTR:2:4;']].map(([eid, metadata]) =>
            ({ pocket: 2, eid, item: { id: 5, metadata } }) as ownerEquipmentItem);
        const model = gearModel(input({ profile: {} as ownerProfile, totems }), emptyData(), 0);
        expect(group(model, 'totem').rows.map(r => r.key)).toEqual(['totem:t2']);
    });

    it('takes the base apart, up to what the server sends, and lists the skills beside the groups', () => {
        const profile = { trainingTalent: 17, skillRanks: { 100: 1 } } as unknown as ownerProfile;
        const data = buildGearData({ skill_rank: [{ skill_id: 100, skill_level: 1, race: 'base', bonus_str: 3 }] });
        const panel = { level: 11, exploLevel: 3, parts: { str: [100, 0, 0, 0, 0] } } as unknown as ownerPanel;
        const model = gearModel(input({ profile, panel }), { data }, 0);
        const base = model.groups[0]!;
        expect([base.id, base.label, base.sum]).toEqual(['base', '基礎值', { str: 100 }]);
        // Start 55; ten and two levels of 0.75 and 0.25 for 雙槍手; the rest is not explained.
        expect(base.rows.map(r => [r.name, r.stats.str])).toEqual([
            ['初始值', 55], ['等級 11', 10], ['探險等級 3', 2], ['技能加成', 3], ['秘法等級加成', undefined], ['未知差值', 30],
        ]);
        expect(model.totals.str.value).toBe(100);
        expect(model.groups.some(g => g.id === 'skill')).toBe(false);
        expect(model.lists.map(g => [g.id, g.label, g.sum])).toEqual([['skill', '技能加成', { str: 3 }], ['arcana', '秘法等級加成', {}]]);
    });

    it('tells the awakenings of an echo stone, also those without a stat column and negative ones', () => {
        const step = (ability_code: string, each: number, description: string, local_name: string, standard = 1) =>
            ({ ability_code, initial_value: each, value_per_level: each, standard, description, local_name });
        const data = buildGearData({ metalware_realview: [
            step('SkillVar2:23002', 1, '示範最大傷害值 (每1等級增加1)', '增加'),
            step('SkillVar8:20018', -1000, '示範冷卻時間減少 (每1等級減少1秒)', '秒 減少', 0.001),
            step('SkillVar1:54105', 8, '示範傷害值倍率(每1等級增加8%)', '% 增加'),
        ] });
        const stone = (pocket: number, awakening?: object[]) =>
            ({ pocket, eid: `e${pocket}`, item: { id: 53934, metadata: 'MIESBG:4:30;', awakening } }) as unknown as ownerEquipmentItem;
        const line = (skill: number, variable: number, level: number) => ({ code: 155, level, skill, var: variable });
        const model = gearModel(input({ equipment: [
            stone(62, [line(23002, 2, 17), line(20018, 8, 19)]), stone(63), stone(64, [line(54105, 1, 20), line(1, 1, 3)]),
        ] }), { data }, 0);
        expect(group(model, 'echo').rows.map(r => r.awakening)).toEqual([
            [{ name: '示範最大傷害值', value: '+17', level: 17 }, { name: '示範冷卻時間減少', value: '-19秒', level: 19 }],
            undefined,
            [{ name: '示範傷害值倍率', value: '+160%', level: 20 }, { name: 'SkillVar1:1', value: '—', level: 3 }],
        ]);
        expect(group(blankModel(model), 'echo').rows.every(r => !r.awakening)).toBe(true);
    });
    it('notes the level of a relic beside it, or that it cannot be told', () => {
        const data = buildGearData({ optionset: [{ optionset_id: 73027, local_name: '示範', description: '', option_list: 'relic_of_murias, 1.5, 59120, 1, 100' }] });
        const relic = (pocket: number, value: number) =>
            ({ pocket, eid: `e${pocket}`, item: { id: 9, metadata: 'IMROM:4:73027;', relicEffects: [{ code: 1, value }] } }) as unknown as ownerEquipmentItem;
        const rows = group(gearModel(input({ equipment: [relic(32, 1350), relic(33, 1351)] }), { data }, 0), 'relic').rows;
        expect(rows.map(r => r.note)).toEqual([{ label: '等級', value: '9' }, { label: '等級', value: '不明' }, undefined, undefined]);
    });

    it('adds the blessing stage and the event condition of the gear code', () => {
        const panel = { charType: 10001, parts: { str: [100, 0, 0, 0, 0], attackMax: [0] } } as unknown as ownerPanel;
        const profile = { blessing: 3 } as unknown as ownerProfile;
        const conditions = [{ id: 1175, params: '6:f:36;15:f:42;' }];
        const data = buildGearData({ character_condition: [{ condition_id: 1175, local_name: '示範活動' }] });
        const model = gearModel(input({ panel, profile, conditions }), { data }, 0);
        const five = (n: number) => ({ str: n, int: n, dex: n, will: n, luck: n });
        expect(group(model, 'blessing')).toMatchObject({ label: '布蘿妮的祝福', sum: five(3) });
        expect(group(model, 'condition')).toMatchObject({
            label: '活動增益', sum: { ...five(36), attackMax: 42 },
            rows: [{ label: '活動期間', name: '示範活動' }],
        });
        expect(model.totals.str.value).toBe(139);
    });

    it('has no blessing group without a stage, so nothing asks for one', () => {
        for (const profile of [{}, { blessing: 0 }] as unknown as ownerProfile[]) {
            const ids = gearModel(input({ profile }), emptyData(), 0).groups.map(g => g.id);
            expect(ids).not.toContain('blessing');
        }
    });

    it('tells the battle service as a multiplier, not as extra damage', () => {
        const model = gearModel(input({ conditions: [{ id: 747, params: '' }] }), { data: buildGearData({}) }, 0);
        const g = group(model, 'condition');
        expect(g?.rows.map(r => [r.name, r.stats, r.extra])).toEqual([['優質戰鬥服務', {}, '最終傷害 ×1.01']]);
        expect(g?.sum.extraDamage).toBeUndefined();
    });

    describe('multipliers of the finished damage', () => {
        const until = 'FL_BonusDamage0:8:63933692400000;FL_BonusDamage0_t:s:x;'; // 2026-12-24 07:00 in Taiwan
        const at = (now: string, set: 0 | 1 = 0) => gearModel(input({
            now: new Date(now), conditions: [{ id: 747, params: '' }],
            equipment: [10, 12, 51].map(pocket => ({
                pocket, eid: `e${pocket}`, item: pocket === 51 ? { id: 85629 } : { id: 1, metadata: until },
            })) as never,
        }), { data: buildGearData({}) }, set);
        const note = (m: ReturnType<typeof at>, pocket: number) =>
            m.groups.flatMap(g => g.rows).find(r => r.key === `p:${pocket}`)?.note;

        it('lists each by itself and all together, and none as extra damage', () => {
            const model = at('2026-12-24T06:59:59+08:00');
            expect(model.finalDamage).toEqual([
                { label: '工匠額外傷害', value: '×1.03' }, { label: '達可達的強力威光', value: '×1.05' },
                { label: '優質戰鬥服務', value: '×1.01' }, { label: '最終傷害合計', value: '×1.0923' },
            ]);
            expect(model.totals.extraDamage.value ?? 0).toBe(0);
            expect(note(model, 10)).toEqual({ label: '工匠額外傷害　最終傷害（到 2026-12-24 07:00）', value: '×1.03' });
            expect(note(model, 12)).toBeUndefined();
            expect(note(model, 51)).toEqual({ label: '所有攻擊　最終傷害', value: '×1.05' });
        });
        it('does not count the artisan bonus once its time is over, and says so', () => {
            const model = at('2026-12-24T07:00:00+08:00');
            expect(model.finalDamage.map(f => f.label)).toEqual(['達可達的強力威光', '優質戰鬥服務', '最終傷害合計']);
            expect(note(model, 10)).toEqual({ label: '工匠額外傷害', value: '已過期（2026-12-24）' });
        });
        it('takes the artisan bonus from the main hand of the chosen set only', () => {
            expect(at('2026-12-22T12:00:00+08:00', 1).finalDamage.map(f => f.label)).not.toContain('工匠額外傷害');
        });
        it('has no line for all of them when there is one, and none without any', () => {
            const one = gearModel(input({ conditions: [{ id: 747, params: '' }] }), { data: buildGearData({}) }, 0);
            expect(one.finalDamage).toEqual([{ label: '優質戰鬥服務', value: '×1.01' }]);
            expect(gearModel(input({}), { data: buildGearData({}) }, 0).finalDamage).toEqual([]);
        });
    });

    it('lists on a row the lines that do not count', () => {
        const data = buildGearData({ optionset: [{
            optionset_id: 9, local_name: '示範賦予', description: '示範甲時力量+5\n示範乙時力量+7', option_list: '',
        }] });
        const line = (value: number, func: number) => ({ code: 10, value, cond: { func, a: 5, b: 0 } });
        const equipment = [{ pocket: 8, eid: 'e8', item: {
            id: 1, enchantPrefix: 9, prefixEffects: [line(5, 99), line(7, 16)],
        } as unknown as ownerEquipmentItem['item'] }];
        const model = gearModel(input({ equipment, conditions: [] }), { data }, 0);
        const head = rowsOf(model).find(r => r.key === 'p:8')!;
        expect(head.stats).toEqual({ str: 5 });
        expect(head.inactive).toEqual(['示範乙時力量+7']);
        expect(rowsOf(model).filter(r => r.inactive)).toHaveLength(1);
    });

    it('adds a row of its own for the bullets of the gun, beside the weapon on the same pocket', () => {
        const equipment = [{ pocket: 10, eid: 'e10', item: {
            id: 1, metadata: 'GBAMAX:4:30;GBAMIN:4:20;',
        } as ownerEquipmentItem['item'] }];
        const rows = (set: 0 | 1) => group(gearModel(input({ equipment }), emptyData(), set), 'weapon').rows;
        const bullets = rows(0).find(r => r.label === '子彈')!;
        expect(bullets).toMatchObject({ key: 'p:10:2', name: null, stats: { attackMax: 30, attackMin: 20 } });
        expect(isDimmed('weapon', bullets)).toBe(false);
        expect(rows(0)[0]!.key).toBe('p:10');
        expect(rows(1).map(r => r.label)).not.toContain('子彈');
    });

    const enchanted = (pocket: number) => ({ pocket, eid: `e${pocket}`, item: {
        id: 1, enchantPrefix: 9,
        prefixEffects: [99, 16].map(func => ({ code: 10, value: 5, cond: { func, a: 5, b: 0 } })),
    } as unknown as ownerEquipmentItem['item'] });
    const conditional = () => buildGearData({ optionset: [{
        optionset_id: 9, local_name: '示範賦予', description: '示範甲時力量+5', option_list: '',
    }] });

    it('tells no condition of the weapon set that is not held, until the sets are switched', () => {
        const equipment = [enchanted(11)];
        const told = (set: 0 | 1) => rowsOf(gearModel(input({ equipment, conditions: [] }), { data: conditional() }, set))
            .filter(r => r.inactive).map(r => [r.key, r.inactive!.length]);
        expect(told(0)).toEqual([]);
        expect(told(1)).toEqual([['p:11', 1]]);
    });

    it('drops the condition texts from a blank model', () => {
        const model = gearModel(input({ equipment: [enchanted(8)], conditions: [] }), { data: conditional() }, 0);
        expect(rowsOf(model).some(r => r.inactive)).toBe(true);
        expect(rowsOf(blankModel(model)).filter(r => 'inactive' in r)).toEqual([]);
    });

    it('gives no text for an unmet condition it cannot put into words', () => {
        const data = buildGearData({ optionset: [{
            optionset_id: 9, local_name: '示範賦予', description: '',
            option_list: ': IsSupportRace(2) : SetParamOnEquip(Str, +5);',
        }] });
        // An ASCII clause, then a condition the module has no words for at all.
        const equipment = [{ pocket: 8, eid: 'e8', item: { id: 1, enchantPrefix: 9, prefixEffects: [
            { code: 10, value: 5, condSkill: 2 }, { code: 10, value: 7, cond: { func: 16, a: 5, b: 0 } },
        ] } as unknown as ownerEquipmentItem['item'] }];
        const profile = { supportRace: 1 } as unknown as ownerProfile;
        const model = gearModel(input({ equipment, profile, conditions: [] }), { data }, 0);
        const head = rowsOf(model).find(r => r.key === 'p:8')!;
        expect(head.inactive).toEqual(['', '']);
    });

    // One line that cannot be told and one the character does not meet.
    const judged = () => [99, 16].map(func => ({ code: 10, value: 5, cond: { func, a: 5, b: 0 } }));
    const upgraded = (pocket: number, over: Record<string, unknown>) =>
        ({ pocket, eid: `e${pocket}`, item: { id: 1, ...over } as unknown as ownerEquipmentItem['item'] });
    const told = (equipment: ownerEquipmentItem[], set: 0 | 1 = 0) => rowsOf(
        gearModel(input({ equipment, conditions: [] }), emptyData(), set),
    ).filter(r => r.inactive).map(r => [r.key, r.inactive!.length]);

    it('tells the conditions of upgrade, holy fire and artisan lines on the row of their item', () => {
        const all = { upgradeEffects: judged(), fireEffects: judged(), artisanEffects: judged() };
        // A weapon, an armour, an aura and a relic that does not work.
        const equipment = [10, 8, 51, 32].map(pocket => upgraded(pocket, all));
        // Artisan lines count on weapons and armour only; the relic does not work.
        expect(told(equipment)).toEqual([['p:10', 3], ['p:8', 3], ['p:32', 2], ['p:51', 2]]);
    });

    it('tells an artisan line that is the only one of its item', () => {
        expect(told([upgraded(5, { artisanEffects: judged() })])).toEqual([['p:5', 1]]);
    });

    it('tells no upgrade or artisan condition of the weapon set that is not held', () => {
        const equipment = [upgraded(11, { upgradeEffects: judged(), artisanEffects: judged() })];
        expect(told(equipment, 0)).toEqual([]);
        expect(told(equipment, 1)).toEqual([['p:11', 2]]);
    });

    it('marks a special upgrade without figures, and no other row', () => {
        const equipment = [upgraded(10, { special: { type: 1024, level: 99 }, artisanEffects: [{ code: 10, value: 5 }] })];
        const rows = rowsOf(gearModel(input({ equipment }), emptyData(), 0));
        expect(rows.filter(r => r.noFigure).map(r => r.label)).toEqual(['特殊改造']);
    });

    it('gives the erg, special upgrade and artisan rows of a weapon keys of their own', () => {
        const data = buildGearData({ erg_weapon_ability: [
            { is_dark: 0, erg_type_id: 1, erg_level: 50, weapon_set_id: 1, base_var1: 20 },
        ] });
        const equipment = [upgraded(10, {
            id: 40813, metadata: 'IMEWSI:4:1;IMEET:4:1;IMEEL:4:50;',
            special: { type: 1024, level: 7 }, artisanEffects: [{ code: 10, value: 5 }],
        })];
        const rows = group(gearModel(input({ equipment }), { data }, 0), 'weapon').rows;
        const added = rows.filter(r => ['聚能', '特殊改造', '工匠改造'].includes(r.label));
        expect(added.map(r => r.label)).toEqual(['聚能', '特殊改造', '工匠改造']);
        expect(added.map(r => r.pocket)).toEqual([undefined, undefined, undefined]);
        expect(added.map(r => isDimmed('weapon', r))).toEqual([false, false, false]);
        expect(new Set(rows.map(r => r.key)).size).toBe(rows.length);
    });

    it('gives the agreed totals for the fixture character', async () => {
        const gear = JSON.parse(await inflateToText(code.trim().replace('mogugi-gear:1:', '')));
        const entry = (e: any) => ({ ...e, eid: `e${e.pocket}` });
        const full = input({
            name: gear.name,
            panel: gear.panel,
            profile: {
                ...gear.profile,
                ogham: gear.ogham,
                skillRanks: gear.skillRanks,
                blessing: gear.blessing,
                egoWeapons: gear.egoWeapons?.map((w: any) => ({ eid: `e${w.pocket}`, type: w.type, options: w.options })),
            },
            equipment: gear.items.map(entry),
            totems: gear.totems?.map(entry) ?? null,
            conditions: gear.conditions,
            farm: gear.farm && { recorded: true, count: gear.farm.length, at: 0,
                items: gear.farm.map((f: any) => ({ facilityId: f.facility, metadata: f.text })) },
        });
        const data = buildGearData(JSON.parse(fixtureTables));
        for (const [set, name] of [[0, 'I'], [1, 'II']] as const) {
            const { totals } = gearModel(full, { data }, set);
            const values = Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, v.value]));
            expect(values, name).toEqual(JSON.parse(expected)[name]);
        }
    });
});

describe('farm rows', () => {
    const row = (over: Partial<GearRow>): GearRow => (
        { key: 'farm:0', label: '農場', name: null, stats: {}, unmapped: 0, covered: false, pet: false, ...over });

    it('keeps a house slot bright when its pet gives an effect without a stat column', () => {
        expect(isDimmed('farm', row({ pet: true, unmapped: 1 }))).toBe(false);
        expect(isDimmed('farm', row({ pet: true, state: '沒有寵物' }))).toBe(true);
        expect(isDimmed('farm', row({ pet: true, unmapped: 1, covered: true }))).toBe(true);
        expect(isDimmed('farm', row({ unmapped: 1 }))).toBe(true);
    });

    it('dims a covered row, and a farm row that gives nothing', () => {
        expect(isDimmed('farm', row({ stats: { str: 1 } }))).toBe(false);
        expect(isDimmed('farm', row({}))).toBe(true);
        expect(isDimmed('farm', row({ stats: { str: 1 }, covered: true }))).toBe(true);
        expect(isDimmed('title', row({}))).toBe(false);
    });

    it('tells the short state of a covered model and of a house slot without a pet', () => {
        const facility = (id: number, kit: number) => ({ facility_id: id, kit_item_id: kit, additional_bonus_id: 1 });
        const data = buildGearData({
            farm_facility: [
                facility(1, 11), facility(2, 12),
                { facility_id: 602, local_name: '示範小屋', description: '休息中效果 - 力量 +5, 敏捷 +3' },
            ],
            gear_item_name: [{ item_id: 11, local_name: '示範大' }, { item_id: 12, local_name: '示範小' }],
        });
        const at = (facilityId: number, metadata: string) => ({ facilityId, metadata });
        const farm = { recorded: true, count: 3, at: 0, items: [at(1, 'EST:1:9;'), at(2, 'EST:1:5;'), at(602, 'PHSLOT1:8:1;')] };
        const rows = group(gearModel(input({ farm }), { data }, 0), 'farm').rows;
        expect(rows.map(r => r.state)).toEqual([undefined, '有更高的，未生效', undefined, '沒有寵物']);
    });

    it('marks the pet house slots by the key of the module', () => {
        const slot = (key?: string) => ({ label: '農場', name: null, stats: {}, key });
        const rows = adaptRows({ id: 'farm', name: '農場物品', sum: {},
            rows: [slot('item:1'), slot('pet:602:1')] }, new Map(), [], []);
        expect(rows.map(r => r.pet)).toEqual([false, true]);
    });
});

describe('unreadSources', () => {
    const profile = {
        titles: { titleId: 0, optionTitleId: 0 }, talent: { grandmasterTalentId: 255, ownedTitleIds: [] },
        multiClass: { currentClassId: 0, classes: [] }, ogham: [], skillRanks: {}, egoWeapons: [], blessing: 0,
    } as unknown as ownerProfile;
    const farm = { recorded: true, count: 0, at: 0, items: [] };
    const read = (over: Partial<GearInput> = {}) => unreadSources(input({ profile, farm, totems: [], conditions: [], ...over }));

    it('names nothing when all is read, empty lists and zero included', () => {
        expect(read()).toEqual([]);
    });

    it.each([
        ['titles', '稱號'], ['talent', '才能'], ['multiClass', '秘法'], ['skillRanks', '技能段位'],
        ['ogham', '歐甘符文'], ['egoWeapons', '精靈武器'], ['blessing', '布蘿妮的祝福'],
    ])('names an unread %s', (key, name) => {
        for (const value of [null, undefined]) {
            expect(read({ profile: { ...profile, [key]: value } })).toEqual([name]);
        }
    });

    it('names unread totems, conditions and farm', () => {
        expect(read({ totems: null })).toEqual(['圖騰']);
        expect(read({ conditions: null })).toEqual(['活動增益']);
        expect(read({ farm: null })).toEqual(['農場物品']);
        expect(read({ farm: { ...farm, recorded: false } })).toEqual(['農場物品']);
    });

    it('names several at once, farm first', () => {
        expect(read({ farm: null, totems: null, profile: { ...profile, talent: null, titles: null } }))
            .toEqual(['農場物品', '稱號', '才能', '圖騰']);
    });

    it('names nothing before a snapshot', () => {
        expect(unreadSources(input())).toEqual([]);
    });
});
