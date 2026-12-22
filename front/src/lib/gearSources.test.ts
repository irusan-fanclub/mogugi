import { describe, it, expect } from 'vitest';
import { buildSources } from './gearSources';
import { OGHAM_RUNE_NAMES } from './gearNames.gen';
import type { SlotEntry } from './equipStats';
import type { IndexItem } from './itemIndex';

type Input = Parameters<typeof buildSources>[0];
const item = (over: Partial<IndexItem> = {}) => ({ id: 1, ...over }) as IndexItem;
const entry = (name: string, over: Partial<IndexItem> = {}): SlotEntry => ({ item: item(over), name, brief: '', tip: null });
const input = (over: Partial<Input> = {}): Input => ({ entries: new Map(), set: 0, totems: [], runes: null, ...over });
const build = (over: Partial<Input> = {}) => buildSources(input(over));
const group = (label: string, over: Partial<Input> = {}) => build(over).find(g => g.label === label)!;

describe('buildSources', () => {
    it('lists the groups in the web page order', () => {
        expect(build().map(g => g.label)).toEqual([
            '武器', '防具・飾品', '遺物', '回音石', '歐甘符文', '威光・星塵', '農場物品', '圖騰', '技能加成', '才能等級加成', '秘法等級加成', '艾維卡加成',
        ]);
    });
    it('lists every slot, empty ones without a name or stats', () => {
        const ids = (label: string) => group(label).rows.map(r => r.id);
        expect(ids('武器')).toEqual(['p:10', 'p:14']);
        expect(ids('防具・飾品')).toEqual(['p:8', 'p:5', 'p:6', 'p:7', 'p:9', 'p:16', 'p:17']);
        expect(ids('遺物')).toEqual(['p:32', 'p:33', 'p:34', 'p:35']);
        expect(ids('回音石')).toEqual(['p:62', 'p:63', 'p:64']);
        expect(ids('威光・星塵')).toEqual(['p:51', 'p:54']);
        expect(group('遺物').rows[0]).toMatchObject({ name: null, stats: {} });
    });
    it('keeps a row for the sources mogugi cannot read', () => {
        for (const [label, id] of [['農場物品', 'farm'], ['技能加成', 'skill'], ['才能等級加成', 'talent'], ['秘法等級加成', 'arcana']]) {
            expect(group(label).rows).toEqual([{ id, slot: label, name: null, stats: {} }]);
            expect(group(label).total).toEqual({});
        }
    });
    it('takes the Eweca bonus of the five stats from the character parts', () => {
        const six = (eweca: number) => [1, 2, 3, 4, eweca, 6];
        const parts = { str: six(447), int: six(0), dex: six(3), will: six(4), luck: six(5) } as Input['parts'];
        const stats = { str: 447, dex: 3, will: 4, luck: 5 };
        expect(group('艾維卡加成', { parts })).toMatchObject({
            id: 'eweca', total: stats, rows: [{ id: 'eweca', slot: '艾維卡加成', name: null, read: true, stats }],
        });
        for (const unread of [null, undefined]) {
            expect(group('艾維卡加成', { parts: unread }).rows).toEqual(
                [{ id: 'eweca', slot: '艾維卡加成', name: null, read: false, stats: {} }]);
        }
    });
    it('counts only the chosen weapon set', () => {
        const entries = new Map([
            [10, entry('甲', { defense: 10 })], [14, entry('乙', { defense: 1 })],
            [11, entry('丙', { defense: 200 })], [13, entry('丁', { defense: 20 })],
        ]);
        const one = group('武器', { entries, set: 0 });
        expect(one.rows.map(r => [r.id, r.slot, r.name])).toEqual([['p:10', '主手', '甲'], ['p:14', '副手', '乙']]);
        expect(one.total).toEqual({ defense: 11 });
        const two = group('武器', { entries, set: 1 });
        expect(two.rows.map(r => [r.id, r.slot, r.name])).toEqual([['p:11', '主手', '丙'], ['p:13', '副手', '丁']]);
        expect(two.total).toEqual({ defense: 220 });
    });
    it('maps item stats to the columns, totals the rows and drops zeros and unshown stats', () => {
        const entries = new Map([
            [8, entry('頭', { defense: 3, protection: 2, metadata: 'MDEF:f:1.5;', blessEffects: [{ code: 1, value: 20 }, { code: 19, value: 4 }] })],
            [5, entry('衣', { defense: 4, suffixEffects: [{ code: 20, value: -2 }] })],
        ]);
        const g = group('防具・飾品', { entries });
        expect(g.rows[0].stats).toEqual({ defense: 3, protection: 2, magicDefense: 1.5, life: 20 });
        expect(g.rows[1].stats).toEqual({ defense: 4, protection: -2 });
        expect(g.total).toEqual({ defense: 7, magicDefense: 1.5, life: 20 });
    });
    it('leaves balance out of a total when more than one row has it', () => {
        const one = new Map([[10, entry('甲', { balance: 60 })], [14, entry('乙', { defense: 1 })]]);
        expect(group('武器', { entries: one }).total).toEqual({ balance: 60, defense: 1 });
        const both = new Map([[10, entry('甲', { balance: 60, defense: 2 })], [14, entry('乙', { balance: 60, defense: 1 })]]);
        const g = group('武器', { entries: both });
        expect(g.total).toEqual({ defense: 3 });
        expect(g.rows.map(r => r.stats.balance)).toEqual([60, 60]);
    });
    it('leaves weapon damage out of the total when both hands have it, and adds it elsewhere', () => {
        const hand = { attackMin: 1, attackMax: 2 };
        const weapon = group('武器', { entries: new Map([[10, entry('甲', hand)], [14, entry('乙', hand)]]) });
        expect(weapon.total).toEqual({});
        expect(weapon.split).toEqual(['attackMin', 'attackMax']);
        const lines = [{ code: 16, value: 3 }, { code: 22, value: 5 }];
        const entries = new Map([[16, entry('左', { suffixEffects: lines })], [17, entry('右', { suffixEffects: lines })]]);
        const armor = group('防具・飾品', { entries });
        expect(armor.total).toEqual({ attackMax: 6, balance: 10 });
        expect(armor.split).toEqual([]);
    });
    it('lists only the totems that add stats', () => {
        const totems = [
            { eid: '1', name: '甲圖騰', item: item({ metadata: 'ITOTACT:b:true;ISBSTR:2:5;' }) },
            { eid: '2', name: '乙圖騰', item: item({ metadata: 'ITOTOPGEN:b:true;ITOTACT:b:true;' }) },
            { eid: '3', name: '丙圖騰', item: item({ attackMax: 10, metadata: 'ITOTACT:b:true;' }) },
        ];
        const g = group('圖騰', { totems });
        expect(g.rows.map(r => [r.id, r.name, r.stats])).toEqual([
            ['totem:1', '甲圖騰', { str: 5 }], ['totem:3', '丙圖騰', { attackMax: 10 }],
        ]);
        expect(g.total).toEqual({ str: 5, attackMax: 10 });
    });
    it('puts the runes in their five slots', () => {
        const runes = [{ kind: 12, level: 3, options: [], slot: 2 }, { kind: 999, level: 1, options: [], slot: 5 }];
        const g = group('歐甘符文', { runes });
        expect(g.rows.map(r => r.id)).toEqual(['ogham:1', 'ogham:2', 'ogham:3', 'ogham:4', 'ogham:5']);
        expect(g.rows.map(r => r.name)).toEqual([null, OGHAM_RUNE_NAMES[12], null, null, '#999']);
        expect(OGHAM_RUNE_NAMES[12]).toBeTruthy();
        expect(group('歐甘符文').rows.map(r => r.name)).toEqual([null, null, null, null, null]);
    });
});
