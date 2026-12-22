import { describe, it, expect } from 'vitest';
import { skillRankLabel, totemStats } from './totemStats';
import type { IndexItem } from './itemIndex';

const totem = (over: Partial<IndexItem> = {}) => ({ id: 1, ...over }) as IndexItem;
const meta = (metadata: string) => totemStats(totem({ metadata }));

describe('totemStats', () => {
    it('reads the five stats of an all-stat totem', () => {
        expect(meta('ITOTACT:b:true;ISBSTR:2:26;ISBDEX:2:13;ISBINT:2:6;ISBLUCK:2:9;ISBWILL:2:3;'))
            .toEqual({ str: 26, dex: 13, int: 6, luck: 9, will: 3 });
    });
    it('takes max damage and defense from the item, the rest from metadata', () => {
        expect(totemStats(totem({ attackMax: 10, metadata: 'IMITCD:f:7;IMITAKD:f:1.8;' }))).toEqual({ attackMax: 10, critDamage: 7 });
        expect(totemStats(totem({ defense: 6, metadata: 'MDEF:f:22;' }))).toEqual({ defense: 6, magicDefense: 22 });
        expect(meta('IMITBD:f:0.5;')).toEqual({ extraDamage: 0.5 });
        expect(meta('ISBMAGICDMG:2:20;')).toEqual({ magicAttack: 20 });
        expect(meta('ISBLIFE:f:59;ISBMANA:f:15;ISBSTAM:f:53;')).toEqual({ life: 59, mana: 15, stamina: 53 });
    });
    it('spreads all-alchemy damage over the four columns', () => {
        expect(meta('IMITAAD:2:8;')).toEqual({ alchemyFire: 8, alchemyWater: 8, alchemyWind: 8, alchemyEarth: 8 });
    });
    it('reads the eight enhanceable charm slots in their fixed order', () => {
        expect(meta('EHTOPT1:2:1;EHTOPT2:2:2;EHTOPT3:2:3;EHTOPT4:2:4;EHTOPT5:2:5;EHTOPT6:2:6;EHTOPT7:2:7;EHTOPT8:2:8;'))
            .toEqual({ int: 1, str: 2, luck: 3, dex: 4, will: 5, life: 6, stamina: 7, mana: 8 });
    });
    it('adds the charm bonus option by its id, on top of the same stat', () => {
        expect(meta('MIETBI:2:18;MIETBV:2:11;')).toEqual({ alchemyEarth: 11 });
        expect(totemStats(totem({ defense: 6, metadata: 'MIETBI:2:10;MIETBV:2:4;' }))).toEqual({ defense: 10 });
        expect(meta('MIETBI:2:39;MIETBV:2:5;')).toEqual({ balance: 5 });
        expect(meta('MIETBI:2:59;MIETBV:2:3;')).toEqual({ extraDamage: 3 });
        expect(meta('MIETBI:2:27;MIETBV:2:18;')).toEqual({});
    });
    it('ignores the charm bonus ids that are unconfirmed', () => {
        for (const id of [15, 16, 17, 33, 34, 46, 48, 57]) expect(meta(`MIETBI:2:${id};MIETBV:2:1;`)).toEqual({});
    });
    it('gives nothing for an activated totem without readable stats', () => {
        expect(meta('ITOTOPGEN:b:true;ITOTACT:b:true;')).toEqual({});
    });
});

describe('skillRankLabel', () => {
    it('names the raw rank values', () => {
        expect([0, 1, 6, 7, 15, 16, 18].map(skillRankLabel)).toEqual(['練習', 'F', 'A', '9', '1', '1 段', '3 段']);
    });
    it('falls back to the raw value', () => {
        expect(skillRankLabel(19)).toBe('#19');
    });
});
