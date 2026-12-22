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
    equipment: [worn(10, 'EHTOPT1:2:10;')], totems: [worn(70)],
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

describe('buildGear', () => {
    it('carries the raw parts and the limits of the panel', () => {
        const full = { ...panel, parts: { balance: [1, 2, 3], armorPierce: [40] }, limits: { str: 950 } } as unknown as ownerPanel;
        expect(buildGear(input({ panel: full })).panel).toEqual(full);
    });
    it('writes the raw values in order', () => {
        const gear = buildGear(input());
        expect(Object.keys(gear)).toEqual([
            'v', 'capturedAt', 'mogugi', 'name', 'panel', 'profile', 'items', 'farm', 'ogham', 'totems', 'skillRanks',
            'egoWeapons',
        ]);
        expect(gear).toMatchObject({ v: 1, mogugi: 'v9.9.9', name: NAME, panel });
    });

    it('drops the unused item fields and every eid', () => {
        const gear = buildGear(input());
        const item = { id: 40010, qty: 1, attackMax: 12, metadata: 'EHTOPT1:2:10;' };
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

    it('lifts ogham and skill ranks out of the profile', () => {
        const gear = buildGear(input());
        expect(gear.ogham).toEqual([{ kind: 12, level: 3, options: [10, 23], slot: 2 }]);
        expect(gear.skillRanks).toEqual({ '59120': 18 });
        expect(gear.profile).toEqual({ titles: { titleId: 1, optionTitleId: 0 }, talent: null, multiClass: null });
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

    it('drops other players\u2019 names from item and totem metadata', () => {
        const meta = 'OWNER:s:甲;EHTOPT1:2:10;LSOW:s:甲;MKNAME:s:乙;IMDN:s:丙;AUTHOR:s:丁;TITLE:s:曲名;';
        const gear = buildGear(input({ name: '甲', equipment: [worn(10, meta)], totems: [worn(70, meta)] }));
        const metadata = 'EHTOPT1:2:10;TITLE:s:曲名;';
        expect(gear.items).toMatchObject([{ item: { metadata } }]);
        expect(gear.totems).toMatchObject([{ item: { metadata } }]);
        expect(gear.name).toBe('甲');
    });

    it('matches metadata keys exactly', () => {
        const meta = 'XOWNER:s:甲;OWNERX:s:乙;';
        expect(buildGear(input({ equipment: [worn(10, meta)] })).items).toMatchObject([{ item: { metadata: meta } }]);
    });

    it('does not mutate its inputs', () => {
        const i = input({ equipment: [worn(10, 'OWNER:s:甲;EHTOPT1:2:10;')] });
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

    it('carries the conditions, empty when read and none', () => {
        const conditions = [{ id: 7, params: 'ATK:4:12;RATE:f:1.5;' }, { id: 9, params: '' }];
        expect(buildGear(input({ conditions })).conditions).toEqual(conditions);
        expect(buildGear(input({ conditions: [] })).conditions).toEqual([]);
        expect(buildGear(input({ conditions: null }))).not.toHaveProperty('conditions');
    });

    it('strips the condition params that can name a player or an entity', () => {
        const params = 'NAME:s:甲;ATK:4:12;OWNER:8:4503;SBT:8:5201;broken;K::1;:4:1;URL:b:a:b;LAST:4:1';
        const gear = buildGear(input({ conditions: [{ id: 7, params }] }));
        expect(gear.conditions).toEqual([{ id: 7, params: 'ATK:4:12;SBT:8:5201;URL:b:a:b;' }]);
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
        + 'PHSLOT2:s:4503000000000003;PHSLOT3:s:;JBD:s:4503000000000004;';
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
