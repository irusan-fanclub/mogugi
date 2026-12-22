import { describe, it, expect } from 'vitest';
import { GEAR_COLUMNS, bigStats, fmtStat, gearStats, unsortedStats } from './gearStats';
import { buildSources } from './gearSources';
import type { IndexItem } from './itemIndex';
import type { ownerPanel, panelParts, statLimits } from '@/protocols';

// *Mod, the server sums and the window fields are decoys: only *Base may be read.
const six = (base: number) => [base, 999, 999, 999, 999, 999];
const parts = (over: Partial<panelParts> = {}): panelParts => ({
    attackMin: [0, 999, 999, 999], attackMax: [0, 999, 999, 999], balance: [0, 999, 999],
    str: six(1886), int: six(2425), dex: six(2009), will: six(1314), luck: six(798),
    base: { life: 3622, mana: 3526, stamina: 3454, defense: 0, protection: 0 },
    defense: [0, 0, 0], protection: [0, 0, 0], magicDefense: [0, 0], magicProtection: [0, 0],
    weaponAttack: {
        melee: [999, 999], range: [999, 999], dualGun: [999, 999], shuriken: [999, 999],
        combatTalent: [999, 999], archeryTalent: [999, 999], chainBlade: [999, 999], knuckle: [999, 999],
    },
    ...over,
});
const panel = (over: Partial<ownerPanel> = {}) => ({
    level: 200, str: 1, strMod: 999, intMod: 999, lifeMax: 999, attackMin: 999, attackMax: 999, balance: 999,
    critical: 999, magicAttackMod: 999, defenseMod: 999, protectionMod: 999, magicDefenseMod: 999,
    magicProtectionMod: 999, parts: parts(), limits: null, ...over,
}) as ownerPanel;
const limits: statLimits = {
    life: 2375, mana: 2375, stamina: 2375, str: 950, int: 950, dex: 950, will: 950, luck: 950,
    critical: 14, balance: 4,
};

const item = (over: Partial<IndexItem>) => ({ id: 1, ...over }) as IndexItem;
const sources = (
    weapons: Record<number, Partial<IndexItem>> = {}, totemMeta: string[] = [], totemAttackMax = 0,
    charParts: panelParts | null = null,
) =>
    buildSources({
        parts: charParts,
        entries: new Map(Object.entries(weapons).map(([p, i]) => [Number(p), { item: item(i), name: 'x', brief: '', tip: null }])),
        set: 0,
        totems: [
            ...totemMeta.map((metadata, n) => ({ eid: String(n), name: 't', item: item({ metadata }) })),
            ...(totemAttackMax ? [{ eid: 'a', name: 't', item: item({ attackMax: totemAttackMax }) }] : []),
        ],
        runes: null,
    });

describe('GEAR_COLUMNS', () => {
    it('lists the 23 columns in the web page order', () => {
        expect(GEAR_COLUMNS.map(c => c.key)).toEqual([
            'attackMax', 'attackMin', 'magicAttack', 'alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth',
            'critDamage', 'extraDamage', 'balance', 'armorPierce', 'str', 'int', 'dex', 'will', 'luck',
            'life', 'mana', 'stamina', 'defense', 'protection', 'magicDefense', 'magicProtection',
        ]);
        expect(GEAR_COLUMNS.filter(c => c.percent).map(c => c.key)).toEqual(['critDamage', 'extraDamage', 'balance']);
    });
});

describe('gearStats', () => {
    it('adds the sources to the base value and never reads the server sums', () => {
        const s = gearStats(panel(), sources({}, ['ISBSTR:2:74;ISBLIFE:2:100;']));
        expect(s).toMatchObject({ str: 1960, life: 3722 });
        const changed = panel({ strMod: -5, parts: parts({ str: [1886, 0, 0, 0, 0, 0] }) });
        expect(gearStats(changed, sources({}, ['ISBSTR:2:74;'])).str).toBe(1960);
    });
    it('shows the base alone and leaves the rest to the sources', () => {
        const s = gearStats(panel(), sources());
        expect(Object.keys(s)).toEqual(GEAR_COLUMNS.map(c => c.key));
        expect(s).toMatchObject({ str: 1886, int: 2425, dex: 2009, will: 1314, luck: 798, life: 3622, mana: 3526, stamina: 3454 });
        for (const k of [
            'attackMin', 'attackMax', 'balance', 'defense', 'protection', 'magicAttack', 'magicDefense', 'magicProtection',
            'critDamage', 'extraDamage', 'armorPierce', 'alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth',
        ] as const) expect(s[k], k).toBeNull();
    });
    it('adds base values for damage, balance, defense and protection', () => {
        const p = panel({ parts: parts({
            attackMin: [1, 9, 9, 9], attackMax: [2, 9, 9, 9], balance: [3, 9, 9],
            base: { life: 1, mana: 1, stamina: 1, defense: 4, protection: 5 },
        }) });
        expect(gearStats(p, sources())).toMatchObject({ attackMin: 1, attackMax: 2, balance: 3, defense: 4, protection: 5 });
    });
    it('caps the five stats and balance once the limits are known', () => {
        const groups = sources({ 10: { balance: 30 } }, ['ISBINT:2:60;']);
        const p = { parts: parts({ balance: [60, 0, 0] }) };
        expect(gearStats(panel({ ...p, limits }), groups)).toMatchObject({ int: 2450, balance: 84 });
        expect(gearStats(panel(p), groups)).toMatchObject({ int: 2485, balance: 90 });
    });
    it('adds a totem bonus to the weapon damage', () => {
        const s = gearStats(panel(), sources({ 10: { attackMin: 85, attackMax: 234 } }, [], 35));
        expect(s).toMatchObject({ attackMin: 85, attackMax: 269 });
    });
    it('has no damage or balance when both hands carry it', () => {
        const hand = { attackMin: 85, attackMax: 234, balance: 60 };
        const groups = sources({ 10: hand, 14: hand }, [], 35);
        const weapon = groups.find(g => g.id === 'weapon')!;
        expect(weapon.total).toEqual({});
        expect(weapon.rows.map(r => r.stats)).toEqual([hand, hand]);
        expect(gearStats(panel(), groups)).toMatchObject({ attackMin: null, attackMax: null, balance: null });
    });
    it('needs the parts for the columns that start from a base value', () => {
        for (const p of [null, panel({ parts: null }), panel({ parts: undefined })]) {
            const s = gearStats(p, sources({ 10: { attackMax: 7 } }, ['ISBSTR:2:74;MDEF:f:2;']));
            expect(s).toMatchObject({
                str: null, int: null, dex: null, will: null, luck: null, life: null, mana: null, stamina: null,
                attackMax: 7, magicDefense: 2,
            });
        }
    });
});

describe('Eweca bonus', () => {
    // Limit is 2450, so the total may reach 2750.
    const str = (base: number, eweca: number, capped = true) => {
        const p = parts({ str: [base, 0, 0, 0, eweca, 0] });
        return gearStats(panel({ parts: p, limits: capped ? limits : null }), sources({}, [], 0, p)).str;
    };
    it('is added after the base side is capped, up to 300 over the limit', () => {
        expect(str(1886, 100)).toBe(1986);
        expect(str(2600, 100)).toBe(2550);
        expect(str(2600, 447)).toBe(2750);
        expect(str(2400, 447)).toBe(2750);
    });
    it('is not capped while the limits are unknown', () => {
        expect(str(2600, 447, false)).toBe(3047);
    });
    it('is counted once and leaves the unsorted remainder smaller by itself', () => {
        const p = parts({ str: [1886, 439, 0, 0, 447, 130] });
        const c = panel({ parts: p, limits });
        const groups = sources({}, ['ISBSTR:2:32;'], 0, p);
        expect(gearStats(c, groups).str).toBe(2365);
        expect(unsortedStats(c, groups).str).toBe(537);
        expect(unsortedStats(c, sources({}, ['ISBSTR:2:32;'])).str).toBe(537 + 447);
    });
});

describe('fmtStat', () => {
    it('drops the decimals like the game', () => {
        expect([1710.5, 7088.6, -224.37, 0, -0.5].map(v => fmtStat(v))).toEqual(['1710', '7088', '-224', '0', '0']);
        expect(fmtStat(0.7 + 0.2 + 0.1)).toBe('1');
    });
    it('keeps one decimal for percents', () => {
        expect([9.5, 9.54, -0.01].map(v => fmtStat(v, true))).toEqual(['9.5%', '9.5%', '0%']);
    });
    it('dashes unknowns', () => {
        expect([fmtStat(null), fmtStat(undefined, true)]).toEqual(['—', '—']);
    });
});

describe('bigStats', () => {
    it('follows the arcana', () => {
        expect(bigStats(2)).toEqual(['magicAttack']);
        expect(bigStats(3)).toEqual(['magicAttack']);
        expect(bigStats(8)).toEqual(['alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth']);
        expect(bigStats(7)).toEqual(['attackMax', 'attackMin']);
        expect(bigStats(0)).toEqual(['attackMax', 'attackMin']);
    });
});

describe('unsortedStats', () => {
    const server = panel({
        parts: parts({
            str: [100, 1, 2, -3, 4, 5], int: [200, 10, 0, 0, 0, 0], dex: [300, 0, 20, 0, 0, 0],
            will: [400, 0, 0, -30, 0, 0], luck: [500, 0, 0, 0, 40, 0],
            attackMin: [10, 1, 2, 3], attackMax: [20, 4, 5, 6], balance: [30, 7, 8],
            base: { life: 1000, mana: 2000, stamina: 3000, defense: 50, protection: 6 },
            defense: [50, 8, 23], protection: [6, -2, 4], magicDefense: [9, 23], magicProtection: [3, 11],
        }),
        // As Go sends it: the max already contains the mod.
        lifeMax: 1125, lifeMaxMod: 25, manaMax: 2195, manaMaxMod: -5, staminaMax: 3000, staminaMaxMod: 40,
        // Decoys: each is only one half of its server total.
        defenseMod: 999, protectionMod: 999, magicDefenseMod: 999, magicProtectionMod: 999, magicAttackMod: 70,
    });

    it('takes the base and the sources away from the server total', () => {
        expect(unsortedStats(server, sources())).toMatchObject({
            str: 9, int: 10, dex: 20, will: -30, luck: 40,
            attackMin: 6, attackMax: 15, balance: 15,
            life: 125, mana: 195, stamina: 0,
            defense: 31, protection: 2,
            magicAttack: 70, magicDefense: 32, magicProtection: 14,
        });
    });
    it('counts the max mod once', () => {
        const sent = panel({
            parts: parts({ base: { life: 3395, mana: 0, stamina: 0, defense: 0, protection: 0 } }),
            lifeMax: 6500, lifeMaxMod: 3105,
        });
        expect(unsortedStats(sent, sources()).life).toBe(3105);
    });
    it('subtracts what the readable sources give', () => {
        const u = unsortedStats(server, sources({ 8: { defense: 5 } }, ['ISBSTR:2:4;ISBLIFE:4:100;MDEF:f:2;']));
        expect(u).toMatchObject({ str: 5, life: 25, defense: 26, magicDefense: 30 });
    });
    it('has no defense totals from a recording without both halves', () => {
        const old = panel({ parts: parts({
            defense: undefined, protection: undefined, magicDefense: undefined, magicProtection: undefined,
        }) });
        const u = unsortedStats(old, sources({ 8: { defense: 5 } }));
        for (const k of ['defense', 'protection', 'magicDefense', 'magicProtection'] as const) expect(u[k], k).toBeNull();
        expect(u.str).toBe(4995);
    });
    it('has no armor pierce yet, with or without the part', () => {
        for (const armorPierce of [[40], undefined]) {
            const p = panel({ parts: parts({ armorPierce }) });
            expect(gearStats(p, sources()).armorPierce).toBeNull();
            expect(unsortedStats(p, sources()).armorPierce).toBeNull();
        }
    });
    it('has no value for columns the server gives no total of', () => {
        const u = unsortedStats(server, sources({}, ['IMITBD:4:5;']));
        for (const k of ['alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth', 'critDamage', 'extraDamage', 'armorPierce'] as const) {
            expect(u[k]).toBeNull();
        }
    });
    it('uses the values from before the caps', () => {
        const over = panel({ parts: parts({ str: [3000, 100, 0, 0, 0, 0], balance: [90, 3, 0] }), limits });
        expect(gearStats(over, sources())).toMatchObject({ str: 2450, balance: 84 });
        expect(unsortedStats(over, sources())).toMatchObject({ str: 100, balance: 3 });
    });
    it('has no value where two weapons cannot be added', () => {
        const u = unsortedStats(server, sources({ 10: { attackMax: 5, balance: 2 }, 14: { attackMax: 6 } }));
        expect(u.attackMax).toBeNull();
        expect(u.balance).toBe(13);
    });
    it('has nothing without the character values', () => {
        for (const p of [null, panel({ parts: null })]) {
            expect(Object.values(unsortedStats(p, sources()))).toEqual(GEAR_COLUMNS.map(() => null));
        }
    });
});
