import { describe, expect, it } from 'vitest';
import { buildGearData } from '@/vendor/gear/data.js';
import { normalizeGear } from '@/vendor/gear/normalize.js';
import { sourceTable } from '@/vendor/gear/total.js';
import { buildGear, encodeGear, GEAR_PREFIX, type GearInput } from './gearCode';
import type { ownerEquipmentItem, ownerPanel, ownerProfile } from '@/protocols';

const NAME = '測試角色';

const worn = (pocket: number, metadata?: string): ownerEquipmentItem => ({
    pocket,
    eid: `90000000000000${pocket}`,
    item: {
        id: 40000 + pocket, qty: 1, storage: 'equip', container: 'body', x: 1, y: 2,
        colors: ['ffffff'], pocket, attackMax: 12, metadata,
    },
});

const panel = { level: 200, charType: 10001 } as ownerPanel;

const profile = (): ownerProfile => ({
    titles: { titleId: 1, optionTitleId: 0 },
    talent: null,
    multiClass: null,
    ogham: [{ kind: 12, level: 3, options: [10, 23], slot: 2 }],
    skillRanks: { '59120': 18 },
    egoWeapons: [{ eid: worn(10).eid, type: 15, options: '101:5,102:5' }],
});

const input = (over: Partial<GearInput> = {}): GearInput => ({
    name: NAME, panel, profile: profile(),
    equipment: [worn(10, 'MDEF:f:10;')], totems: [worn(70)], magicCircles: null,
    farm: { recorded: true, count: 1, at: 0, items: [{ facilityId: 57, metadata: 'EST:1:5;' }] },
    conditions: null,
    version: 'v9.9.9', now: new Date(2026, 0, 2, 3, 4, 5),
    ...over,
});

async function decode(code: string): Promise<string> {
    const bin = atob(code.slice(GEAR_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).text();
}

describe('encodeGear', () => {
    it('round-trips behind the prefix as base64url', async () => {
        const code = await encodeGear(input());
        expect(code.startsWith('mogugi-gear:1:')).toBe(true);
        expect(code.slice('mogugi-gear:1:'.length)).toMatch(/^[A-Za-z0-9_-]+$/);
        expect(JSON.parse(await decode(code))).toEqual(buildGear(input()));
    });
});

describe('buildGear magic circles', () => {
    const cell = { ability: 274, level: 10, eid: 'x' };
    const at = new Date(2026, 0, 2, 3, 4, 5).getTime() / 1000;

    it('writes the sets with their login time, only ability and level', () => {
        const sets = [[cell, null, { ability: 0, level: 0 }], [null, null, null], [null, null, null], [null, null, null]];
        const { magicCircles } = buildGear(input({ magicCircles: { at, sets } })) as any;
        expect(magicCircles.setsAt).toMatch(/^2026-01-02T03:04:05[+-]/);
        expect(magicCircles.sets).toEqual([[{ ability: 274, level: 10 }, null, { ability: 0, level: 0 }], ...sets.slice(1)]);
        expect(Object.keys(magicCircles)).toEqual(['setsAt', 'sets']);
    });
    it('leaves the field out while unread', () => {
        expect(buildGear(input())).not.toHaveProperty('magicCircles');
    });
});

describe('buildGear extra sets', () => {
    const cell = (slot: number, id: number, metadata?: string) => ({
        slot, eid: `8000${id}`,
        item: { ...worn(5, metadata).item, id, pocket: 2000 + slot, durability: 1, durabilityMax: 2, injuryMin: 3, injuryMax: 4 },
    });
    const extraSets = (active: number | null) => ({
        active,
        sets: [
            { index: 0, items: [] },
            { index: 1, name: '自取名', items: [cell(5, 50, 'MDEF:f:10;OWNER:s:someone;'), cell(6, 60)] },
            { index: 2, items: [] },
            { index: 3, items: [cell(0, 70)] },
        ],
    });
    const ego = { ...profile(), egoWeapons: [{ eid: '800050', type: 2, options: '101:5' }] };
    const built = (over: Partial<GearInput>) => buildGear(input(over)) as any;
    const indices = (over: Partial<GearInput>) => built(over).extraSets.sets.map((s: any) => s.index);

    it('writes the numbers of the game and only the fields that are read', () => {
        const gear = built({ extraSets: extraSets(2), profile: ego });
        expect(gear.extraSets).toEqual({
            active: 2,
            sets: [
                { index: 1, items: [{ slot: 5, item: { id: 50, attackMax: 12, metadata: 'MDEF:f:10;' } }, { slot: 6, item: { id: 60, attackMax: 12 } }],
                    egoWeapons: [{ slot: 5, type: 2, options: '101:5' }] },
                { index: 2, items: [] },
                { index: 3, items: [{ slot: 0, item: { id: 70, attackMax: 12 } }] },
            ],
        });
        expect(gear.items).toEqual(built({ profile: ego }).items);
        expect(gear.egoWeapons).toEqual([]);
        expect(JSON.stringify(gear)).not.toMatch(/eid|8000|someone|自取名/);
        expect(normalizeGear(gear).extraSets).toEqual(gear.extraSets);
    });
    it('keeps the set in use when it is left out, and no other', () => {
        expect(indices({ extraSets: extraSets(1), skippedSets: [1, 3] })).toEqual([1]);
        expect(indices({ extraSets: extraSets(-1), skippedSets: [1] })).toEqual([3]);
        expect(built({ extraSets: extraSets(-1), skippedSets: [1, 3] }).extraSets).toEqual({ active: -1, sets: [] });
    });
    it('carries the ticks, the titles and the echo stones', () => {
        const stone = { ...cell(2, 53935, 'MIESBG:4:30;OWNER:s:someone;'), slot: 2 };
        const titles = { titleId: 102, optionTitleId: 0 };
        const gear = built({ extraSets: { active: 1, ownTitles: { titleId: 101, optionTitleId: 201 }, sets: [
            { index: 0, swap: 0, items: [], titles, echoSwap: 0, echoStones: [] },
            { index: 1, swap: 96, items: [], titles: {}, echoSwap: 7, echoStones: [] },
            { index: 2, swap: 511, items: [], titles: {}, echoSwap: 4, echoStones: [stone] },
            { index: 3, swap: 511, items: [], titles: {}, echoSwap: 7, echoStones: [] },
        ] } });
        expect(gear.extraSets).toEqual({
            active: 1,
            ownTitles: { titleId: 101, optionTitleId: 201 },
            sets: [
                { index: 0, swap: 0, items: [], titles, echoSwap: 0, echoStones: [] },
                { index: 1, swap: 96, items: [], titles: {}, echoSwap: 7, echoStones: [] },
                { index: 2, swap: 511, items: [], titles: {}, echoSwap: 4,
                    echoStones: [{ slot: 2, item: { id: 53935, attackMax: 12, metadata: expect.not.stringContaining('someone') } }] },
            ],
        });
        expect(JSON.stringify(gear)).not.toMatch(/eid|800053935/);
        expect(normalizeGear(gear).extraSets).toEqual(gear.extraSets);
    });
    it('leaves out what was not read', () => {
        expect(built({ extraSets: extraSets(null) }).extraSets).not.toHaveProperty('active');
        for (const none of [undefined, null, { active: null, sets: [] }, { active: -1, sets: [] }]) {
            expect(built({ extraSets: none })).not.toHaveProperty('extraSets');
        }
    });
});

describe('buildGear', () => {
    it('carries the raw parts and the limits of the panel', () => {
        const full = { ...panel, parts: { balance: [1, 2, 3], armorPierce: [40], critRate: [0, 50.5, 16] }, limits: { str: 950 } } as unknown as ownerPanel;
        expect(buildGear(input({ panel: full })).panel).toEqual(full);
    });
    it('writes the raw values in order', () => {
        const gear = buildGear(input());
        expect(Object.keys(gear)).toEqual([
            'v', 'capturedAt', 'mogugi', 'metaRule', 'name', 'panel', 'profile', 'items', 'farm', 'ogham', 'totems', 'skillRanks',
            'egoWeapons',
        ]);
        expect(gear).toMatchObject({ v: 1, mogugi: 'v9.9.9', name: NAME, panel });
    });

    it('drops the unused item fields and every eid', () => {
        const gear = buildGear(input());
        const item = { id: 40010, qty: 1, attackMax: 12, metadata: 'MDEF:f:10;' };
        expect(gear.items).toEqual([{ pocket: 10, item }]);
        expect(gear.totems).toEqual([{ pocket: 70, item: { id: 40070, qty: 1, attackMax: 12 } }]);
        expect(JSON.stringify(gear)).not.toContain('eid');
    });

    it('keeps old-style metalware fields and awakening under version 1', async () => {
        const w = worn(10);
        w.item.metalware = [{ id: 0, level: 20, code: 155, skill: 54306, var: 0 }];
        w.item.awakening = [{ code: 155, level: 20, skill: 54307, var: 8 }];
        const i = input({ equipment: [w] });
        expect(buildGear(i).items).toMatchObject([{ item: { metalware: w.item.metalware, awakening: w.item.awakening } }]);
        const code = await encodeGear(i);
        expect(code.startsWith('mogugi-gear:1:')).toBe(true);
        expect(JSON.parse(await decode(code))).toMatchObject({ v: 1, items: [{ item: { awakening: w.item.awakening } }] });
    });

    it('omits an empty name', () => {
        expect(buildGear(input({ name: '' }))).not.toHaveProperty('name');
    });

    it('keeps absent panel and profile as null', () => {
        expect(buildGear(input({ panel: null, profile: null }))).toMatchObject({ panel: null, profile: null });
    });

    it('sends the farm only when it is on record', () => {
        expect(buildGear(input()).farm).toEqual([{ facility: 57, text: 'EST:1:5;' }]);
        expect(buildGear(input({ farm: null }))).not.toHaveProperty('farm');
        expect(buildGear(input({ farm: { recorded: false, count: 0, at: 0, items: [] } }))).not.toHaveProperty('farm');
        expect(buildGear(input({ farm: { recorded: true, count: 0, at: 0, items: [] } })).farm).toEqual([]);
    });

    it('keeps the training talent, age, rebirths and highest level in the profile, and leaves out what was not read', () => {
        const history = { trainingTalent: 0, age: 11, rebirths: 123, maxLevel: 200 };
        expect(buildGear(input({ profile: { ...profile(), ...history } })).profile).toMatchObject(history);
        expect(JSON.stringify(buildGear(input()).profile)).not.toMatch(/trainingTalent|age|rebirths|maxLevel/);
    });
    it('lifts ogham and skill ranks out of the profile', () => {
        const gear = buildGear(input());
        expect(gear.ogham).toEqual([{ kind: 12, level: 3, options: [10, 23], slot: 2 }]);
        expect(gear.skillRanks).toEqual({ 18: [59120] });
        expect(gear.profile).toEqual({ titles: { titleId: 1, optionTitleId: 0 }, talent: null, multiClass: null });
    });

    it('groups the skills by rank as steps between their ids, and reads them back', () => {
        const skillRanks = { '10003': 15, '10001': 15, '10002': 0, '59120': 18, '10010': 15 };
        const gear = buildGear(input({ profile: { ...profile(), skillRanks } }));
        expect(gear.skillRanks).toEqual({ 0: [10002], 15: [10001, 2, 7], 18: [59120] });
        expect(gear.v).toBe(1);
        expect(normalizeGear(gear).skillRanks).toEqual(skillRanks);
    });

    it('writes ranks that do not fit that form as they are', () => {
        const skillRanks = { '10001': 15, '10002': 99 };
        expect(buildGear(input({ profile: { ...profile(), skillRanks } })).skillRanks).toEqual(skillRanks);
        expect(buildGear(input({ profile: { ...profile(), skillRanks: {} } })).skillRanks).toEqual({});
    });

    it('omits unread ogham and skill ranks but keeps an empty ogham', () => {
        for (const unread of [{ ogham: null, skillRanks: null }, { ogham: undefined, skillRanks: undefined }]) {
            const gear = buildGear(input({ profile: { ...profile(), ...unread } }));
            expect(gear).not.toHaveProperty('ogham');
            expect(gear).not.toHaveProperty('skillRanks');
        }
        expect(buildGear(input({ profile: { ...profile(), ogham: [] } })).ogham).toEqual([]);
    });

    it('omits totems until a snapshot arrives', () => {
        expect(buildGear(input({ profile: null }))).not.toHaveProperty('totems');
        expect(buildGear(input({ totems: [] })).totems).toEqual([]);
        expect(buildGear(input({ totems: null }))).not.toHaveProperty('totems');
    });

    it('leaves out what is not read yet', () => {
        const gear = buildGear(input());
        for (const key of ['skillBonuses', 'conditions']) expect(gear).not.toHaveProperty(key);
    });

    it('keeps only ego weapons that are worn, by pocket in equipment order', () => {
        const egoWeapons = [
            { eid: worn(11).eid, type: 19, options: '' },
            { eid: '1', type: 3, options: '201:1' },
            { eid: worn(10).eid, type: 15, options: '101:5,102:5' },
        ];
        const gear = buildGear(input({
            profile: { ...profile(), egoWeapons }, equipment: [worn(10), worn(5), worn(11)],
        }));
        expect(gear.egoWeapons).toEqual([
            { pocket: 10, type: 15, options: '101:5,102:5' },
            { pocket: 11, type: 19, options: '' },
        ]);
        expect(gear.profile).not.toHaveProperty('egoWeapons');
        expect(JSON.stringify(gear)).not.toContain('eid');
    });

    it('omits unread ego weapons but keeps an empty list', () => {
        for (const egoWeapons of [null, undefined]) {
            expect(buildGear(input({ profile: { ...profile(), egoWeapons } }))).not.toHaveProperty('egoWeapons');
        }
        expect(buildGear(input({ profile: null }))).not.toHaveProperty('egoWeapons');
        expect(buildGear(input({ equipment: [worn(5)] })).egoWeapons).toEqual([]);
    });

    it('lets the numbers of items and totems in, but no names or entity ids', () => {
        const meta = 'OWNER:s:甲;MDEF:f:10;EHLV:4:7;FUTURE_KEY:4:5;FUTURE_TEXT:s:乙;IMBM:8:4503599627370501;BIG:4:4503599627370501;TITLE:s:曲名;';
        const metadata = 'MDEF:f:10;EHLV:4:7;FUTURE_KEY:4:5;';
        const extraSets = { active: 0, sets: [{ index: 0, items: [{ slot: 5, eid: 'x', item: worn(10, meta).item }] }] };
        const gear = buildGear(input({ name: '甲', equipment: [worn(10, meta)], totems: [worn(70, meta)], extraSets })) as any;
        for (const e of [gear.items[0], gear.totems[0], gear.extraSets.sets[0].items[0]]) expect(e.item.metadata).toBe(metadata);
        expect(gear.name).toBe('甲');
        expect(gear.metaRule).toBe(2);
        expect(normalizeGear(gear)).toMatchObject({ metaRule: 2 });
    });

    it('drops a listed key whose value is not a number', () => {
        const meta = 'MDEF:s:甲;MPROT:f:3.5;EHLV:4:7:甲;MIESUI:s:1,2,3;MIESBG:4:;';
        expect(buildGear(input({ equipment: [worn(10, meta)] })).items)
            .toMatchObject([{ item: { metadata: 'MPROT:f:3.5;MIESUI:s:1,2,3;' } }]);
    });

    it('leaves the metadata out when no key is kept', () => {
        const gear = buildGear(input({ equipment: [worn(10, 'OWNER:s:甲;')] })) as { items: { item: object }[] };
        expect(gear.items[0]!.item).not.toHaveProperty('metadata');
    });

    it('does not mutate its inputs', () => {
        const i = input({ equipment: [worn(10, 'OWNER:s:甲;MDEF:f:10;')] });
        const before = structuredClone(i);
        buildGear(i);
        expect(i).toEqual(before);
    });

    it('puts the blessing stage at the top level, never in the profile', () => {
        for (const blessing of [0, 4]) {
            const gear = buildGear(input({ profile: { ...profile(), blessing } }));
            expect(gear.blessing).toBe(blessing);
            expect(gear.profile).not.toHaveProperty('blessing');
            expect(gear.v).toBe(1);
        }
    });

    it('omits an unread blessing stage', () => {
        for (const blessing of [null, undefined]) {
            const gear = buildGear(input({ profile: { ...profile(), blessing } }));
            expect(gear).not.toHaveProperty('blessing');
            expect(gear.profile).not.toHaveProperty('blessing');
        }
        expect(buildGear(input({ profile: null }))).not.toHaveProperty('blessing');
    });

    it('carries the stardust, but of its shapes only the bonus', () => {
        for (const [shapes, supportDamage] of [[[1, 2, 28], 10], [[1, 2], 0], [[], 0]] as [number[], number][]) {
            const gear = buildGear(input({ profile: { ...profile(), stardust: { grade: 6, levels: [5, 5, 5, 5, 5, 1], shapes } } }));
            expect(gear.stardust).toEqual({ grade: 6, levels: [5, 5, 5, 5, 5, 1], supportDamage });
            expect(gear.profile).not.toHaveProperty('stardust');
        }
        for (const stardust of [null, undefined]) {
            const gear = buildGear(input({ profile: { ...profile(), stardust } }));
            expect(gear).not.toHaveProperty('stardust');
            expect(gear.profile).not.toHaveProperty('stardust');
        }
    });

    it('carries which stardust effects are switched on, by the ones the item lists as off', () => {
        const enabled = (metadata: string | undefined, levels = Array(15).fill(10), pocket = 54) => {
            const equipment = [{ pocket, eid: 's', item: { id: 3620000, metadata } }] as never;
            const gear = buildGear(input({ equipment, profile: { ...profile(), stardust: { grade: levels.length, levels, shapes: [] } } }));
            return (gear.stardust as { enabled?: number[] }).enabled;
        };
        expect([undefined, '', 'IMOWCTS:s:;', 'IMOWCTS:s:1;', 'A:1:2;IMOWCTS:s:1,5;', 'IMOWCTS:s:1,2,5;'].map(m => enabled(m)))
            .toEqual([[1, 2, 5], [1, 2, 5], [1, 2, 5], [2, 5], [2], []]);
        expect(enabled('', [5, 5])).toEqual([1, 2]);
        // Unread is not on: an unknown text, or no stardust item.
        expect([enabled('IMOWCTS:s:x;'), enabled('', undefined, 51)]).toEqual([undefined, undefined]);
    });

    it('carries the conditions, empty when read and none', () => {
        const conditions = [{ id: 1175, params: '6:f:36;20:f:4;' }, { id: 9, params: '' }];
        expect(buildGear(input({ conditions })).conditions).toEqual(conditions);
        expect(buildGear(input({ conditions: [] })).conditions).toEqual([]);
        expect(buildGear(input({ conditions: null }))).not.toHaveProperty('conditions');
    });

    it('keeps the listed condition params only, and every condition id', () => {
        const params = '6:f:36;BuffItemOID:8:4503;NAME:s:甲;11:s:甲;broken;15:f:42;';
        const gear = buildGear(input({ conditions: [{ id: 1175, params }, { id: 7, params }] }));
        expect(gear.conditions).toEqual([{ id: 1175, params: '6:f:36;15:f:42;' }, { id: 7, params: '' }]);
    });

    it('stamps local time with a numeric offset', () => {
        const at = buildGear(input()).capturedAt as string;
        expect(at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/);
        expect(at.startsWith('2026-01-02T03:04:05')).toBe(true);
        expect(new Date(at).getTime()).toBe(input().now.getTime());
    });
});

describe('buildGear farm text', () => {
    const house = 'PHSLOT1:8:4503000000000001;PHSLOT1_PREV:8:4503000000000002;PHSLOT1_LAST_COLLECT_TIME:8:12345;'
        + 'PHSLOT2:s:4503000000000003;PHSLOT3:s:;JBD:s:4503000000000004;NEW:s:4503000000000005;';
    const model = 'EST:1:5;ETL:1:3;';
    const farm = { recorded: true, count: 2, at: 0, items: [
        { facilityId: 602, metadata: house }, { facilityId: 57, metadata: model },
    ] };
    const cleaned = () => buildGear(input({ farm })).farm as { facility: number; text: string }[];

    it('tells only whether a pet slot is taken, without any id', () => {
        expect(cleaned()).toEqual([
            { facility: 602, text: 'PHSLOT1:8:1;PHSLOT2:s:1;PHSLOT3:s:;' }, { facility: 57, text: model },
        ]);
        expect(JSON.stringify(cleaned())).not.toContain('4503');
    });

    it('gives the same farm rows as the text it came from', () => {
        const data = buildGearData({
            farm_facility: [
                { facility_id: 602, local_name: '示範寵物小屋', description: '休息中效果 - 力量 +5, 敏捷 +3, 智力 +2' },
                { facility_id: 57, kit_item_id: 11, additional_bonus_id: 1 },
            ],
            gear_item_name: [{ item_id: 11, local_name: '示範模型' }],
        });
        const rows = (list: unknown[]) => sourceTable(normalizeGear({ farm: list }), data)
            .groups.find(g => g.id === 'farm')!.rows;
        const before = rows(farm.items.map(f => ({ facility: f.facilityId, text: f.metadata })));
        expect(before.filter(r => r.key?.startsWith('pet:')).map(r => r.label))
            .toEqual(['寵物小屋', '寵物小屋', '寵物小屋（沒有寵物）']);
        expect(rows(cleaned())).toEqual(before);
    });
});

describe('buildGear pass-through', () => {
    it('carries effect conditions, exploration level and supported race as they come', () => {
        const w = worn(10);
        w.item.prefixEffects = [
            { code: 16, value: 5, condSkill: 40, cond: { func: 6, a: 40, b: 200 } },
            { code: 1, value: 3 },
        ];
        const gear = buildGear(input({
            equipment: [w], panel: { ...panel, exploLevel: 51 }, profile: { ...profile(), supportRace: 0 },
        }));
        expect(gear.items).toMatchObject([{ item: { prefixEffects: w.item.prefixEffects } }]);
        expect(gear.panel).toMatchObject({ exploLevel: 51 });
        expect(gear.profile).toMatchObject({ supportRace: 0 });
        expect(gear.v).toBe(1);
    });

    it('carries artisan, upgrade and holy fire effects under version 1', () => {
        const w = worn(10);
        w.item.artisanEffects = [{ code: 22, value: 9 }];
        w.item.upgradeEffects = [{ code: 16, value: 12, cond: { func: 6, a: 40, b: 200 } }];
        w.item.fireEffects = [{ code: 70000, value: 8 }];
        const { artisanEffects, upgradeEffects, fireEffects } = w.item;
        const gear = buildGear(input({ equipment: [w] }));
        expect(gear.items).toMatchObject([{ item: { artisanEffects, upgradeEffects, fireEffects } }]);
        expect(gear.v).toBe(1);
    });

    it('carries the special upgrade under version 1', () => {
        const w = worn(10);
        w.item.special = { type: 1024, level: 7 };
        const gear = buildGear(input({ equipment: [w] }));
        expect(gear.items).toMatchObject([{ item: { special: { type: 1024, level: 7 } } }]);
        expect(gear.v).toBe(1);
    });
});
