import { describe, expect, it } from 'vitest';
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
});

const input = (over: Partial<GearInput> = {}): GearInput => ({
    name: NAME, hideName: false, panel, profile: profile(),
    equipment: [worn(10, 'EHTOPT1:2:10;')], totems: [worn(70)],
    farm: { recorded: true, count: 1, at: 0, items: [{ facilityId: 57, metadata: 'EST:1:5;' }] },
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
    it('writes the raw values in order', () => {
        const gear = buildGear(input());
        expect(Object.keys(gear)).toEqual([
            'v', 'capturedAt', 'mogugi', 'name', 'panel', 'profile', 'items', 'farm', 'ogham', 'totems', 'skillRanks',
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

    it('omits the name when hidden or empty', () => {
        expect(buildGear(input({ hideName: true }))).not.toHaveProperty('name');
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
    });

    it('leaves out what is not read yet', () => {
        const gear = buildGear(input());
        for (const key of ['skillBonuses', 'egoWeapons', 'conditions']) expect(gear).not.toHaveProperty(key);
    });

    it('removes the name from item and totem metadata when hidden', () => {
        const meta = `LSOW:s:${NAME};EHTOPT1:2:10;OWNER:s:${NAME};`;
        const other = `OWNER:s:別人;MADE:s:${NAME};NOTE:s:a:b;`;
        const gear = buildGear(input({
            hideName: true,
            equipment: [worn(10, meta), worn(11, other)], totems: [worn(70, meta)],
        }));
        const metadata = (list: unknown) => (list as { item: { metadata: string } }[]).map(e => e.item.metadata);
        expect(metadata(gear.items)).toEqual(['EHTOPT1:2:10;', 'NOTE:s:a:b;']);
        expect(metadata(gear.totems)).toEqual(['EHTOPT1:2:10;']);
        expect(JSON.stringify(gear)).not.toContain(NAME);
    });

    it('leaves metadata untouched when the name is shown', () => {
        const meta = `LSOW:s:${NAME};OWNER:s:${NAME};`;
        const gear = buildGear(input({ equipment: [worn(10, meta)] }));
        expect(gear.items).toMatchObject([{ item: { metadata: meta } }]);
    });

    it('does not mutate its inputs', () => {
        const meta = `OWNER:s:${NAME};`;
        const i = input({ hideName: true, equipment: [worn(10, meta)], totems: [worn(70, meta)] });
        const before = structuredClone(i);
        buildGear(i);
        expect(i).toEqual(before);
    });

    it('stamps local time with a numeric offset', () => {
        const at = buildGear(input()).capturedAt as string;
        expect(at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/);
        expect(at.startsWith('2026-01-02T03:04:05')).toBe(true);
        expect(new Date(at).getTime()).toBe(input().now.getTime());
    });
});
