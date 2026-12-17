// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import RecordRow from './RecordRow.vue';
import RecordDetail from './RecordDetail.vue';
import { humanReadableNumber } from '@/lib/util';
import type { BattleRow } from '@/lib/battleFilter';

const row = (extra: Partial<BattleRow> = {}): BattleRow => ({
    key: 'k', file: 'f', code: 'c', tier: '', player: 'p', startedAtLocal: '', sizeBytes: 1, sortTime: 1, ...extra,
});

describe('RecordRow activeDps cell', () => {
    it('renders the humanised number', () => {
        const w = mount(RecordRow, { props: { row: row({ ownerActiveDps: 1234567 }), col: 'activeDps' } });
        expect(w.text()).toBe(humanReadableNumber(1234567));
    });
    it('renders - when missing', () => {
        const w = mount(RecordRow, { props: { row: row(), col: 'activeDps' } });
        expect(w.text()).toBe('-');
    });
});

describe('RecordDetail per-player active DPS', () => {
    it('shows ActiveDps beside Dps and - when missing', () => {
        const players = [
            { EntityId: '1', Name: 'a', Arcana: 1, Damage: 100, Dps: 20, ActiveDps: 1234567 },
            { EntityId: '2', Name: 'b', Arcana: 1, Damage: 50, Dps: 10 },
        ];
        const w = mount(RecordDetail, { props: { row: row({ players }) } });
        const rows = w.findAll('tbody tr');
        const cells = (i: number) => rows[i].findAll('td').map(td => td.text());
        expect(cells(0)[4]).toBe(humanReadableNumber(1234567));
        expect(cells(1)[4]).toBe('-');
        expect(w.find('thead').text()).toContain('活躍 DPS');
    });
});

describe('RecordDetail rewards-only run', () => {
    it('lists every chest by its owner when there is no party data', () => {
        const rewards = { Chests: [
            { Owner: '1', OwnerName: '毛', Items: [{ ItemClass: 9, Count: 1 }] },
            { Owner: '1', OwnerName: '毛', Items: [{ ItemClass: 8, Count: 1 }] },
            { Owner: '2', OwnerName: '菇', Items: [{ ItemClass: 7, Count: 1 }] },
        ] };
        const w = mount(RecordDetail, { props: { row: row({ rewards }) } });
        expect(w.findAll('[data-chest-line]').map(l => l.find('.who').text())).toEqual(['毛', '毛', '菇']);
        expect(w.text()).toContain('個人寶箱 · 3 個');
        expect(w.text()).not.toContain('此紀錄沒有隊伍資料');
    });
});

describe('RecordRow client cell', () => {
    it('renders the version, or - when empty', () => {
        expect(mount(RecordRow, { props: { row: row({ client: 'tw100' }), col: 'client' } }).text()).toBe('tw100');
        expect(mount(RecordRow, { props: { row: row(), col: 'client' } }).text()).toBe('-');
    });
});

describe('RecordRow partyChest cell', () => {
    it('renders icons for party chest items, or a dash', () => {
        const rewards = { PartyChest: { Members: [], Items: [{ ItemClass: 100, Count: 3, Winner: '' }, { ItemClass: 101, Count: 1, Winner: '' }] } };
        const w = mount(RecordRow, { props: { row: row({ rewards }), col: 'partyChest' } });
        expect(w.findAll('.item-icon')).toHaveLength(2);
        const none = mount(RecordRow, { props: { row: row(), col: 'partyChest' } });
        expect(none.text()).toBe('—');
        expect(none.findAll('.item-icon')).toHaveLength(0);
    });
});

describe('RecordDetail rewards', () => {
    const players = [
        { EntityId: '1', Name: 'a', Arcana: 0, Damage: 100, Dps: 20 },
        { EntityId: '2', Name: 'b', Arcana: 0, Damage: 50, Dps: 10 },
    ];
    it('marks a player with no chest as 沒看到開箱', () => {
        const rewards = {
            PartyChest: { Members: ['1', '2'], Items: [{ ItemClass: 100, Count: 1, Winner: 'a' }] },
            Chests: [{ Owner: '1', OwnerName: 'a', Items: [{ ItemClass: 101, Count: 1 }] }],
        };
        const w = mount(RecordDetail, { props: { row: row({ players, partySize: 2, rewards }) } });
        const t = w.text();
        expect(t).toContain('隊伍寶箱');
        expect(t).toContain('個人寶箱 · 1 / 2 人開了');
        expect(t.match(/沒看到開箱/g)).toHaveLength(1);
        expect(t).not.toContain('沒有獎勵紀錄');
    });
    it('says 沒有獎勵紀錄 for an old record', () => {
        const w = mount(RecordDetail, { props: { row: row({ players }) } });
        expect(w.text()).toContain('沒有獎勵紀錄');
    });
});

describe('RecordRow dungeon and rareDrop cells', () => {
    it('names the dungeon', () => {
        expect(mount(RecordRow, { props: { row: row({ code: 'crombas' }), col: 'dungeon' } }).text()).toBe('喀輪巴斯');
    });
    it('shows only the S-grade items of the run, or a dash', () => {
        const rewards = { Chests: [
            { Owner: '1', OwnerName: 'p', Items: [{ ItemClass: 2004, Count: 1 }, { ItemClass: 62059, Count: 1, Enchant: 31523 }] },
            { Owner: '2', OwnerName: 'q', Items: [{ ItemClass: 5100057, Count: 1 }, { ItemClass: 62059, Count: 1, Enchant: 20850 }] },
        ] };
        const w = mount(RecordRow, { props: { row: row({ code: 'crombas', rewards }), col: 'rareDrop' } });
        expect(w.findAll('.item-icon')).toHaveLength(2);
        const plain = { Chests: [{ Owner: '1', OwnerName: 'p', Items: [{ ItemClass: 2004, Count: 1 }, { ItemClass: 62059, Count: 1 }] }] };
        const none = mount(RecordRow, { props: { row: row({ code: 'brileith', rewards: plain }), col: 'rareDrop' } });
        expect(none.text()).toBe('—');
    });
});
