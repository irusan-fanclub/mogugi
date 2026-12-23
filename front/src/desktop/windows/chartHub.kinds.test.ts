// @vitest-environment happy-dom
vi.mock('@/lib/runtimeEnv', async o => ({ ...(await o<object>()), isDesktop: () => true }));
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type Handler = (data: unknown) => void;
const bridge = vi.hoisted(() => ({
    handlers: new Map<string, Handler[]>(),
    emitted: [] as { name: string; data: unknown }[],
}));
vi.mock('@/lib/desktopBridge', () => ({
    onDesktopEvent: async (name: string, cb: Handler) => {
        const list = bridge.handlers.get(name) ?? [];
        list.push(cb);
        bridge.handlers.set(name, list);
        return () => { bridge.handlers.set(name, (bridge.handlers.get(name) ?? []).filter(h => h !== cb)); };
    },
    emitDesktop: async (name: string, data?: unknown) => { bridge.emitted.push({ name, data }); },
}));

import type { EntityDamage } from '@/eventActor';
import {
    actorManager, dcManager, clearTimeRange, setTimeRange, condNameMap, skillNameMap, setShowPetSkills,
} from '@/store';
import { EV, type ChartData } from '@/lib/chartProtocol';
import { selectedTargetId } from '../tabs/battle/battleSelection';
import { startChartHub } from './chartHub';
import { chartHubId } from '@/lib/chartTransport';
import { laneColorVar } from '../charts/dpsTimelineOption';
import { STATUS_PICKS_KEY, type ConditionPayload } from './conditionPayload';
import { SKILL_GROUPS_KEY, SKILL_HIDDEN_KEY, SKILL_SPLIT_KEY, type SkillPayload } from './skillPayload';
import { EMPTY_FIGHT, EMPTY_TARGET_FIGHT, fightContext } from './fightContext';
import { defaultGroups, type SkillGroupsState } from '@/lib/skillAnalysis';
import { loadSetting, saveSetting, resetSettingsForTest } from '@/lib/settingsStorage';
import { DEFAULT_SELF_CC_LIST } from '@/lib/ccTracking';

const fire = (name: string, data: unknown) => (bridge.handlers.get(name) ?? []).forEach(h => h(data));
const msgs = <P>(id?: string) => bridge.emitted
    .filter(e => e.name === EV.data && (!id || (e.data as ChartData).id === id))
    .map(e => e.data as ChartData<P>);
const hit = (At: number, Damage: number, over: Partial<EntityDamage> = {}) =>
    ({ Id: 'p1', TargetId: 't1', SkillId: 10, At, Damage, IsCritical: false, IsDelayed: false, PetId: '', Conditions: [], TargetConditions: [], ...over }) as unknown as EntityDamage;
const hello = (id: string, spec: object, opts: object = {}) => fire(EV.hello, { id, spec, opts });

const P1 = '4503599630022001';
const appear = (Id: string, RaceId: number, Name: string) =>
    ({ EventId: 1, At: 1, Id, RaceId, Name, Height: 1, Weight: 1, Upper: 1, Lower: 1, GuildName: '', OwnerId: '' });
const ccOn = (CCId: number, At: number, AttackerId = P1) =>
    ({ EventId: 4, At, Id: P1, CCId, DisableAt: 0, AttackerId, Params: {} });
const ccOff = (CCId: number, At: number) => ({ EventId: 5, At, Id: P1, CCId });
const feed = (...events: object[]) => events.forEach(e => actorManager.value.onEvent(e as never));

let stop: () => void;
beforeEach(async () => {
    vi.useFakeTimers();
    bridge.handlers.clear();
    bridge.emitted.length = 0;
    actorManager.value.clear();
    for (const k of Object.keys(actorManager.value.entityMap)) delete actorManager.value.entityMap[k];
    for (const k of Object.keys(actorManager.value.groupMap)) delete actorManager.value.groupMap[k];
    dcManager.value.clear();
    clearTimeRange();
    selectedTargetId.value = '';
    condNameMap.value = { 5: 'Five', 7: 'Seven', 9: 'Nine' };
    skillNameMap.value = { 10: 'Smash', 11: 'Slash' };
    stop = await startChartHub();
});
afterEach(() => { stop(); vi.useRealTimers(); });

describe('chart:unbind', () => {
    it('drops the instance unless this hub is the one to keep', () => {
        dcManager.value.onDamage(hit(100, 10));
        hello('d~1', { kind: 'skill', attackerId: 'p1', targetId: '' });
        fire(EV.unbind, { id: 'd~1', keep: chartHubId });
        dcManager.value.onDamage(hit(101, 10));
        vi.advanceTimersByTime(500);
        expect(msgs('d~1')).toHaveLength(2); // still registered: hello + the new hit
        fire(EV.unbind, { id: 'd~1', keep: 'someone-else' });
        dcManager.value.onDamage(hit(102, 10));
        vi.advanceTimersByTime(1000);
        expect(msgs('d~1')).toHaveLength(2);
    });
});

describe('condition kind', () => {
    const P2 = '4503599630022002';
    const COND = { kind: 'condition', attackerId: P1 };
    const pick = (key: string, ids: number[], t: number) => ({ pickEdit: { key, ids, t } });
    const fightOf = (arcanaOf: Record<string, number | null> = {}) => {
        fightContext.value = {
            ...EMPTY_FIGHT,
            statusHistory: id => actorManager.value.entityMap[id]?.conditionHistory ?? [],
            arcana: id => arcanaOf[id] ?? null,
            laneColorOrder: [7, 5],
        };
    };
    beforeEach(() => {
        resetSettingsForTest();
        feed(appear(P1, 10002, 'Hero'), appear(P2, 10002, 'Two'));
        feed(ccOn(5, 10), ccOn(7, 11), ccOff(5, 20), ccOff(7, 30));
        feed({ ...ccOn(9, 12), Id: P2 }, { ...ccOn(5, 12), Id: P2 }, { ...ccOff(9, 14), Id: P2 }, { ...ccOff(5, 16), Id: P2 });
        fightOf({ [P1]: 3, [P2]: 3 });
    });
    afterEach(() => { fightContext.value = EMPTY_FIGHT; });

    it('builds a row per picked status in stored order, with stats, colour, icon and name', () => {
        hello('c', COND, pick('3', [7, 5], 1));
        const m = msgs<ConditionPayload>()[0];
        expect(m.title).toBe('狀態時間軸 - Hero');
        const p = m.payload;
        expect(p).toMatchObject({ player: 'Hero', classKey: '3', win: [10, 30], rangeSec: 20 });
        expect(p.rows.map(r => r.ccId)).toEqual([7, 5]);
        expect(p.rows[0]).toMatchObject({ name: 'Seven', icon: '/icons/cc/7.png', color: 'var(--c-lane-1)' });
        expect(p.rows[0].segs).toEqual([{ a: 11, b: 30, by: 'Hero' }]);
        expect(p.rows[1].stats).toMatchObject({ n: 1, covAll: 0.5, first: 10 });
    });
    it('colours a merged CC with its canonical lane colour', () => {
        feed(ccOn(913, 12), ccOff(913, 18));
        fightContext.value = { ...fightContext.value, laneColorOrder: [5, 912] };
        hello('m', COND, pick('3', [913], 1));
        expect(msgs<ConditionPayload>('m')[0].payload.rows[0].color).toBe(`var(${laneColorVar(1)})`);
    });
    it('an alias fills its canonical row and is not offered on its own', () => {
        feed(ccOn(913, 12), ccOff(913, 18));
        hello('m', COND, pick('3', [912], 1));
        const p = msgs<ConditionPayload>('m')[0].payload;
        expect(p.rows[0].segs).toEqual([{ a: 12, b: 18, by: 'Hero' }]);
        expect(p.options.map(o => o.ccId)).not.toContain(913);
    });
    it('players with the same arcana share one list; a null arcana uses "none"', () => {
        hello('a', COND, pick('3', [5], 1));
        hello('b', { kind: 'condition', attackerId: P2 }, {});
        expect(msgs<ConditionPayload>('b')[0].payload.rows.map(r => r.ccId)).toEqual([5]);
        fightOf({});
        hello('n', COND, {});
        const n = msgs<ConditionPayload>('n')[0].payload;
        expect(n.classKey).toBe('none');
        expect(n.className).toBe('未判定');
        expect(n.rows.map(x => x.ccId)).toEqual(DEFAULT_SELF_CC_LIST);
        hello('n2', COND, pick('none', [9], 2));
        expect(msgs<ConditionPayload>('n2')[0].payload.rows.map(r => r.ccId)).toEqual([9]);
    });
    it('falls back to the battle self CC list for a missing class entry, without writing it; an emptied list stays empty', () => {
        saveSetting('trackedSelfCCIds', [7, 5]);
        hello('d', COND, {});
        expect(msgs<ConditionPayload>('d')[0].payload.rows.map(r => r.ccId)).toEqual([7, 5]);
        expect(loadSetting(STATUS_PICKS_KEY, null as never, (v): v is never => v !== undefined)).toBeNull();
        hello('e', COND, pick('3', [], 5));
        expect(msgs<ConditionPayload>('e')[0].payload.rows).toEqual([]);
        hello('f', COND, pick('3', [9], 6));
        expect(msgs<ConditionPayload>('f')[0].payload.rows.map(r => r.ccId)).toEqual([9]);
    });
    it('a null pickEdit clears the class picks so the defaults apply again', () => {
        saveSetting('trackedSelfCCIds', [7]);
        hello('g', COND, pick('3', [5], 10));
        expect(msgs<ConditionPayload>('g')[0].payload.rows.map(r => r.ccId)).toEqual([5]);
        hello('g', COND, { pickEdit: { key: '3', ids: null, t: 20 } });
        expect(msgs<ConditionPayload>('g').at(-1)!.payload.rows.map(r => r.ccId)).toEqual([7]);
        hello('g', COND, pick('3', [9], 15));
        expect(msgs<ConditionPayload>('g').at(-1)!.payload.rows.map(r => r.ccId)).toEqual([7]);
    });
    it('an older pickEdit does not overwrite a newer one, and bad edits are ignored', () => {
        hello('a', COND, pick('3', [5], 200));
        hello('a', COND, pick('3', [7], 100));
        hello('a', COND, pick('3', [7], 200));
        hello('a', COND, pick('3', [1.5], 300));
        hello('a', COND, pick('3', [7], Number.NaN));
        expect(loadSetting(STATUS_PICKS_KEY, null as never, (v): v is never => true)).toEqual({ picks: { 3: [5] }, t: 200 }); // eslint-disable-line @typescript-eslint/no-unused-vars
    });
    it('a picked status that never appears still gets a row with n 0 and maxGap null', () => {
        hello('c', COND, pick('3', [99], 1));
        const r = msgs<ConditionPayload>()[0].payload.rows[0];
        expect(r).toMatchObject({ ccId: 99, name: 'CC', segs: [], gaps: [] });
        expect(r.stats).toMatchObject({ n: 0, covAll: 0, maxGap: null });
    });
    it('strips the trailing CC id from row and option names', () => {
        condNameMap.value = { ...condNameMap.value, 7: 'Seven 7', 5: 'Five 5' };
        hello('c', COND, pick('3', [7], 1));
        const p = msgs<ConditionPayload>()[0].payload;
        expect(p.rows[0].name).toBe('Seven');
        expect(p.options.map(x => x.name)).toEqual(['Five']);
    });
    it('options exclude picked statuses and sort by active coverage desc', () => {
        hello('c', COND, pick('3', [5], 1));
        const o = msgs<ConditionPayload>()[0].payload.options;
        expect(o.map(x => x.ccId)).toEqual([7]);
        feed(ccOn(9, 25), ccOff(9, 28));
        hello('d', COND, pick('3', [5], 2));
        const o2 = msgs<ConditionPayload>('d')[0].payload.options;
        expect(o2.map(x => x.ccId)).toEqual([7, 9]);
        expect(o2[0]).toMatchObject({ name: 'Seven', icon: '/icons/cc/7.png', n: 1 });
        expect(o2[0].covActive!).toBeGreaterThan(o2[1].covActive!);
    });
    it('with no fight and no history, win is null, rows still list the picks and nothing throws', () => {
        fightContext.value = EMPTY_FIGHT;
        hello('c', COND, pick('none', [5, 7], 1));
        const p = msgs<ConditionPayload>()[0].payload;
        expect(p.win).toBeNull();
        expect(p.rangeSec).toBe(0);
        expect(p.activeSec).toBeNull();
        expect(p.options).toEqual([]);
        expect(p.rows.map(r => r.ccId)).toEqual([5, 7]);
        expect(p.rows[0].stats).toEqual({ n: 0, covAll: 0, covActive: null, maxGap: null, first: null });
    });
    it('an inverted stats window is treated as no window', () => {
        setTimeRange(50, 40);
        hello('c', COND, pick('3', [5], 1));
        const p = msgs<ConditionPayload>()[0].payload;
        expect(p.win).toBeNull();
        expect(p.rangeSec).toBe(0);
        expect(p.activeSec).toBeNull();
    });
    it('fightStart follows the fight span and is null without one', () => {
        hello('a', COND, pick('3', [5], 1));
        expect(msgs<ConditionPayload>('a')[0].payload.fightStart).toBeNull();
        fightContext.value = { ...fightContext.value, span: { start: 8, end: 40 } };
        hello('b', COND, pick('3', [5], 1));
        expect(msgs<ConditionPayload>('b')[0].payload.fightStart).toBe(8);
    });
    it('clips invincible to win and bounds win to the target damage span', () => {
        fightContext.value = { ...fightContext.value, invincible: [[0, 12], [28, 40]] };
        dcManager.value.onDamage(hit(11, 1, { Id: P1 }));
        dcManager.value.onDamage(hit(25, 1, { Id: P1 }));
        selectedTargetId.value = 't1';
        hello('c', COND, pick('3', [5], 1));
        const p = msgs<ConditionPayload>()[0].payload;
        expect(p.win).toEqual([11, 25]);
        expect(p.rangeSec).toBe(14);
        expect(p.invincible).toEqual([[11, 12]]);
    });
    it('re-sends when the stored picks change', () => {
        hello('c', COND, pick('3', [5], 1));
        const n = msgs<ConditionPayload>().length;
        hello('c', COND, pick('3', [5, 7], 2));
        vi.advanceTimersByTime(500);
        expect(msgs<ConditionPayload>().at(-1)!.payload.rows.map(r => r.ccId)).toEqual([5, 7]);
        expect(msgs<ConditionPayload>().length).toBeGreaterThan(n);
    });
});

describe('skill kind without skillId (技能時間軸)', () => {
    const base = () => {
        dcManager.value.onDamage(hit(100, 1500, { Conditions: [{ CCId: 5 }, { CCId: 7 }] as never, TargetConditions: [{ CCId: 9 }] as never }));
        dcManager.value.onDamage(hit(110, 20, { IsCritical: true, IsDelayed: true, SkillId: 11 }));
        dcManager.value.onDamage(hit(120, 30, { TargetId: 't2' }));
    };
    it('lists hits with names, flags and cond lists', () => {
        base();
        hello('h', { kind: 'skill', attackerId: 'p1', targetId: '' });
        const p = msgs<SkillPayload>()[0].payload;
        expect(p.header).toBe('技能時間軸（p1）');
        expect(p.hits).toHaveLength(3);
        expect(p.hits[0]).toMatchObject({
            at: 100, skillId: 10, crit: false, delayed: false,
            cond: [{ id: 5, name: 'Five' }, { id: 7, name: 'Seven' }], targetCond: [{ id: 9, name: 'Nine' }],
        });
        expect(p.hits[0].damage).toBe('1,500');
        expect(p.skillIcon).toBeNull();
        expect(p.skills![10]).toEqual({ name: 'Smash', icon: '/icons/skill/10.png' });
        expect(Object.keys(p.skills!)).toEqual(['10', '11']);
    });
    it('the spec target filters the hits', () => {
        base();
        hello('h', { kind: 'skill', attackerId: 'p1', targetId: 't2' });
        expect(msgs<SkillPayload>()[0].payload.hits.map(h => h.at)).toEqual([120]);
    });
    it('the all-hits log uses the time-filtered damages and updates with the range', () => {
        base();
        hello('h', { kind: 'skill', attackerId: 'p1', targetId: '' });
        expect(msgs<SkillPayload>()[0].payload.hits).toHaveLength(3);
        setTimeRange(105, 125);
        vi.advanceTimersByTime(500);
        expect(msgs<SkillPayload>()[1].payload.hits.map(h => h.at)).toEqual([110, 120]);
        expect(msgs<SkillPayload>()[1].payload.header).toBe('技能時間軸（p1）');
    });
    it('lists hits by time even when they arrived out of order', () => {
        dcManager.value.onDamage(hit(120, 1));
        dcManager.value.onDamage(hit(100, 1, { SkillId: 11 }));
        hello('h', { kind: 'skill', attackerId: 'p1', targetId: '' });
        const p = msgs<SkillPayload>()[0].payload;
        expect(p.hits.map(h => [h.at, h.skillId])).toEqual([[100, 11], [120, 10]]);
    });
    it('sends no stats: the window shows none', () => {
        base();
        hello('h', { kind: 'skill', attackerId: 'p1', targetId: '' });
        const p = msgs<SkillPayload>()[0].payload;
        expect(p.stats).toBeNull();
        expect(p.groupStats).toEqual([]);
    });
    it('caps the hit list and says so in the header', () => {
        for (let i = 0; i < 5100; i++) dcManager.value.onDamage(hit(1000 + i, 1));
        hello('h', { kind: 'skill', attackerId: 'p1', targetId: '' });
        const p = msgs<SkillPayload>()[0].payload;
        expect(p.hits).toHaveLength(5000);
        expect(p.hits.at(-1)!.at).toBe(1000 + 5099);
        expect(p.header).toContain('5100');
    });
});

describe('skill kind', () => {
    const SKILL = { kind: 'skill', attackerId: 'p1', targetId: '', skillId: 10 };
    const isAny = (v: unknown): v is { state: SkillGroupsState; t: number } => !!v;
    beforeEach(() => resetSettingsForTest());
    afterEach(() => { fightContext.value = EMPTY_FIGHT; });
    it('skill provider computes stats over all hits but sends newest 5000', () => {
        for (let i = 0; i < 5001; i++) dcManager.value.onDamage(hit(1000 + i, 1));
        hello('s', SKILL);
        const m = msgs<SkillPayload>()[0];
        expect(m.payload.stats!.hits).toBe(5001);
        expect(m.payload.hits).toHaveLength(5000);
        expect(m.payload.hits.at(-1)!.at).toBe(1000 + 5000);
        expect(m.payload.header).toContain('最近 5000 筆');
        expect(m.payload.header).toContain('5001');
    });
    it('pet hits follow the skill table pet setting', () => {
        dcManager.value.onDamage(hit(1000, 100));
        dcManager.value.onDamage(hit(1001, 50, { PetId: 'pet1' }));
        try {
            hello('s', SKILL);
            expect(msgs<SkillPayload>('s').at(-1)!.payload.stats!.damage).toBe(100);
            setShowPetSkills(true);
            hello('p', SKILL);
            expect(msgs<SkillPayload>('p').at(-1)!.payload.stats!.damage).toBe(150);
        } finally {
            setShowPetSkills(false);
        }
    });
    it('hit rows show an alias CC as its canonical id', () => {
        dcManager.value.onDamage(hit(1000, 1, { Conditions: [{ CCId: 913 }] as never }));
        hello('s', SKILL);
        const p = msgs<SkillPayload>('s')[0].payload;
        expect(p.hits[0].cond.map(c => c.id)).toEqual([912]);
        expect(p.options.map(o => o.ccId)).toEqual([912]);
    });
    it('skill hit rows carry the full damage with separators and the new title', () => {
        dcManager.value.onDamage(hit(1000, 1234567));
        hello('s', SKILL);
        const m = msgs<SkillPayload>()[0];
        expect(m.payload.hits[0].damage).toBe('1,234,567');
        expect(m.payload.header).toMatch(/^單一技能分析（.+：.+）/);
    });
    it('skill payload carries the skill icon and a time base at or before the first hit', () => {
        dcManager.value.onDamage(hit(1000, 1));
        hello('s', SKILL);
        const p = msgs<SkillPayload>('s')[0].payload;
        expect(p.skillIcon).toBe(`/icons/skill/${SKILL.skillId}.png`);
        expect(p.startAt).toBeLessThanOrEqual(p.hits[0].at);
    });
    it('stale groupsEdit does not overwrite a newer one', () => {
        const a = defaultGroups();
        a.groups[0].name = 'A';
        const b = defaultGroups();
        b.groups[0].name = 'B';
        hello('s', SKILL, { groupsEdit: { state: a, t: 200 } });
        hello('s', SKILL, { groupsEdit: { state: b, t: 100 } });
        expect(loadSetting(SKILL_GROUPS_KEY, null as never, isAny)).toEqual({ state: a, t: 200, v: 2 });
        for (const m of msgs<SkillPayload>()) expect(m.payload.groups).toEqual(a);
    });
    const named = (n: string) => { const g = defaultGroups(); g.groups[0].name = n; return g; };
    it('an older t does not overwrite after the in-memory state is gone (reload)', () => {
        const a = named('A'), b = named('B');
        saveSetting(SKILL_GROUPS_KEY, { state: a, t: 500, v: 2 });
        hello('s', SKILL, { groupsEdit: { state: b, t: 400 } });
        expect(msgs<SkillPayload>()[0].payload.groups).toEqual(a);
    });
    it('groups saved before the 吼崩 preset give way to it once, then edits are kept', () => {
        saveSetting(SKILL_GROUPS_KEY, { state: named('old'), t: 900 });
        hello('s', SKILL);
        expect(msgs<SkillPayload>()[0].payload.groups.groups.map(g => g.name)).toEqual(['吼崩', '純吼', '純崩', '正常']);
        const mine = named('mine');
        hello('s', SKILL, { groupsEdit: { state: mine, t: 50 } });
        expect(msgs<SkillPayload>().at(-1)!.payload.groups).toEqual(mine);
        expect(loadSetting(SKILL_GROUPS_KEY, null as never, isAny)).toEqual({ state: mine, t: 50, v: 2 });
    });
    it('an equal t is ignored', () => {
        const a = named('A'), b = named('B');
        hello('s', SKILL, { groupsEdit: { state: a, t: 300 } });
        hello('s', SKILL, { groupsEdit: { state: b, t: 300 } });
        expect(msgs<SkillPayload>().at(-1)!.payload.groups).toEqual(a);
    });
    it('a newer t with an invalid state is ignored', () => {
        const a = named('A');
        hello('s', SKILL, { groupsEdit: { state: a, t: 300 } });
        hello('s', SKILL, { groupsEdit: { state: { groups: [], baseId: 'x' }, t: 400 } });
        expect(msgs<SkillPayload>().at(-1)!.payload.groups).toEqual(a);
    });
    it('sends a new message when the stored groups change', () => {
        const a = named('A'), b = named('B');
        hello('s', SKILL, { groupsEdit: { state: a, t: 10 } });
        const n = msgs<SkillPayload>().length;
        saveSetting(SKILL_GROUPS_KEY, { state: b, t: 20, v: 2 });
        vi.advanceTimersByTime(500);
        expect(msgs<SkillPayload>()).toHaveLength(n + 1);
        expect(msgs<SkillPayload>().at(-1)!.payload.groups).toEqual(b);
    });
    it('splitEdit is stored with its t, returned, and only a newer t replaces it', () => {
        hello('s', SKILL);
        expect(msgs<SkillPayload>()[0].payload.split).toBeNull();
        hello('s', SKILL, { splitEdit: { ratio: 0.3, t: 200 } });
        hello('s', SKILL, { splitEdit: { ratio: 0.7, t: 100 } });
        hello('s', SKILL, { splitEdit: { ratio: 0.8, t: 200 } });
        hello('s', SKILL, { splitEdit: { ratio: 5, t: 300 } });
        expect(loadSetting(SKILL_SPLIT_KEY, null as never, isAny)).toEqual({ ratio: 0.3, t: 200 });
        expect(msgs<SkillPayload>().at(-1)!.payload.split).toBe(0.3);
        hello('s', SKILL, { splitEdit: { ratio: 0.5, t: 400 } });
        expect(msgs<SkillPayload>().at(-1)!.payload.split).toBe(0.5);
    });
    it('hiddenEdit is stored with its t, returned, and only a newer t replaces it', () => {
        hello('s', SKILL, { hiddenEdit: { ids: ['self:5'], t: 200 } });
        hello('s', SKILL, { hiddenEdit: { ids: ['self:9'], t: 100 } });
        hello('s', SKILL, { hiddenEdit: { ids: 'x' as never, t: 300 } });
        expect(loadSetting(SKILL_HIDDEN_KEY, null as never, isAny)).toEqual({ ids: ['self:5'], t: 200 });
        expect(msgs<SkillPayload>().at(-1)!.payload.hiddenCc).toEqual(['self:5']);
        hello('s', SKILL, { hiddenEdit: { ids: [], t: 400 } });
        expect(msgs<SkillPayload>().at(-1)!.payload.hiddenCc).toEqual([]);
    });
    it('hiddenEdit keeps only well-formed side:id strings, deduplicated and capped', () => {
        hello('s', SKILL, { hiddenEdit: { ids: ['self:5', 'bad', 'self:5', 'target:x', 'target:7', 3], t: 10 } });
        expect(msgs<SkillPayload>().at(-1)!.payload.hiddenCc).toEqual(['self:5', 'target:7']);
        const many = Array.from({ length: 600 }, (_, i) => `self:${i}`);
        hello('s', SKILL, { hiddenEdit: { ids: many, t: 20 } });
        expect(msgs<SkillPayload>().at(-1)!.payload.hiddenCc).toHaveLength(500);
    });
    it('payload carries the stored t of each value', () => {
        hello('s', SKILL, { groupsEdit: { state: defaultGroups(), t: 11 }, splitEdit: { ratio: 0.4, t: 22 }, hiddenEdit: { ids: [], t: 33 } });
        const p = msgs<SkillPayload>().at(-1)!.payload;
        expect([p.groupsT, p.splitT, p.hiddenT]).toEqual([11, 22, 33]);
    });
    it('skill provider with empty fight context', () => {
        dcManager.value.onDamage(hit(100, 5));
        fightContext.value = EMPTY_FIGHT;
        hello('s', SKILL);
        const p = msgs<SkillPayload>()[0].payload;
        expect(p.stats!.castsPerSec).toBeNull();
        expect(p.activeSec).toBeNull();
        expect(p.rangeSec).toBe(0);
        expect(p.stats!.casts).toBe(1);
    });
    it('a skill with hits but no use records counts each hit as a cast', () => {
        for (const At of [100, 102, 106]) dcManager.value.onDamage(hit(At, 5));
        hello('s', SKILL);
        const s = msgs<SkillPayload>()[0].payload.stats!;
        expect([s.casts, s.activeCasts, s.activeHits, s.activeHitRate]).toEqual([3, 3, 3, 1]);
        expect(s.castGapAvg).toBe(3);
        expect(s.castGapMax).toBe(4);
    });
    it('a skill with use records keeps them as its casts', () => {
        feed(appear('p1', 10002, 'Hero'));
        actorManager.value.entityMap['p1'].skillUses.push(...[{ SkillId: 10, At: 100 }] as never[]);
        for (const At of [100, 102, 106]) dcManager.value.onDamage(hit(At, 5));
        hello('s', SKILL);
        const s = msgs<SkillPayload>()[0].payload.stats!;
        expect([s.casts, s.activeCasts, s.activeHits, s.activeHitRate]).toEqual([1, 1, 3, 3]);
    });
    it('uses the fight context for activeSec, span and casts', () => {
        feed(appear('p1', 10002, 'Hero'));
        actorManager.value.entityMap['p1'].skillUses.push(...[{ SkillId: 10, At: 100 }, { SkillId: 11, At: 101 }, { SkillId: 10, At: 110 }] as never[]);
        dcManager.value.onDamage(hit(100.5, 5));
        fightContext.value = { ...EMPTY_FIGHT, forTarget: () => ({ ...EMPTY_TARGET_FIGHT, span: { start: 100, end: 130 }, activeSec: () => 10 }) };
        hello('s', SKILL);
        const p = msgs<SkillPayload>()[0].payload;
        expect(p.activeSec).toBe(10);
        expect(p.rangeSec).toBe(30);
        expect(p.stats!.casts).toBe(2);
        expect(p.stats!.castsPerSec).toBeCloseTo(0.2);
        setTimeRange(100, 105);
        vi.advanceTimersByTime(500);
        const q = msgs<SkillPayload>().at(-1)!.payload;
        expect(q.rangeSec).toBe(5);
        expect(q.stats!.casts).toBe(1);
    });
    it('counts an owned summon cast as the attacker cast, not a pet cast', () => {
        feed(appear('p1', 10002, 'Hero'), { ...appear('m1', 990001, 'Puppet'), OwnerId: 'p1' }, { ...appear('pet', 30001, 'Pet'), OwnerId: 'p1' });
        const uses = (id: string, ats: number[]) => actorManager.value.entityMap[id].skillUses.push(...ats.map(At => ({ SkillId: 10, At })) as never[]);
        uses('p1', [100]);
        uses('m1', [102, 104]);
        uses('pet', [103]);
        dcManager.value.onDamage(hit(100.5, 5));
        hello('s', SKILL);
        expect(msgs<SkillPayload>()[0].payload.stats!.casts).toBe(3);
    });
    it('uses the window target active time, not the battle tab selection', () => {
        dcManager.value.onDamage(hit(100, 5, { TargetId: 'tA' }));
        const asked: string[] = [];
        fightContext.value = {
            ...EMPTY_FIGHT,
            activeSec: () => 99,
            forTarget: t => { asked.push(t); return { ...EMPTY_TARGET_FIGHT, activeSec: () => (t === 'tA' ? 12 : null) }; },
        };
        hello('s', { ...SKILL, targetId: 'tA' });
        expect(msgs<SkillPayload>()[0].payload.activeSec).toBe(12);
        expect(asked).toContain('tA');
    });
    it('names and icons for stored conds absent from the hits', () => {
        const g = defaultGroups();
        g.groups[0].conds = [{ side: 'self', ccId: 7, has: true }, { side: 'target', ccId: 42, has: false }];
        dcManager.value.onDamage(hit(100, 5));
        hello('s', SKILL, { groupsEdit: { state: g, t: 5 } });
        const p = msgs<SkillPayload>()[0].payload;
        expect(p.options).toEqual([]);
        expect(p.condInfo[7]).toEqual({ name: 'Seven', icon: '/icons/cc/7.png' });
        expect(p.condInfo[42].icon).toBe('/icons/cc/42.png');
    });
    it('options count a repeated CC once per hit', () => {
        dcManager.value.onDamage(hit(100, 5, { Conditions: [{ CCId: 5 }, { CCId: 5 }] as never }));
        dcManager.value.onDamage(hit(101, 5));
        hello('s', SKILL);
        expect(msgs<SkillPayload>()[0].payload.options.map(o => o.coverage)).toEqual([0.5]);
    });
    it('options list both sides with coverage', () => {
        dcManager.value.onDamage(hit(100, 5, { Conditions: [{ CCId: 5 }, { CCId: 7 }] as never, TargetConditions: [{ CCId: 9 }] as never }));
        dcManager.value.onDamage(hit(101, 5, { Conditions: [{ CCId: 5 }] as never }));
        hello('s', SKILL);
        const o = msgs<SkillPayload>()[0].payload.options;
        expect(o.map(x => [x.side, x.ccId, x.coverage])).toEqual([['self', 5, 1], ['self', 7, 0.5], ['target', 9, 0.5]]);
        expect(o[0]).toMatchObject({ name: 'Five', icon: '/icons/cc/5.png' });
    });
    it('strips the trailing CC id from option and per-hit names', () => {
        condNameMap.value = { ...condNameMap.value, 42: 'Wind 42' };
        dcManager.value.onDamage(hit(100, 5, { Conditions: [{ CCId: 42 }] as never, TargetConditions: [{ CCId: 42 }] as never }));
        hello('s', SKILL);
        const p = msgs<SkillPayload>()[0].payload;
        expect(p.options.map(x => x.name)).toEqual(['Wind', 'Wind']);
        expect(p.hits[0].cond[0].name).toBe('Wind');
        expect(p.hits[0].targetCond[0].name).toBe('Wind');
    });
});
