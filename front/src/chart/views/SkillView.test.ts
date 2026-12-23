// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { mount, VueWrapper } from '@vue/test-utils';
import SkillView from './SkillView.vue';
import { CHART_VIEWS } from '../views';
import type { SkillHit, SkillPayload } from '@/desktop/windows/skillPayload';
import { fmtCoverage, type SkillStats, type SkillGroupsState } from '@/lib/skillAnalysis';


const stats = (over: Partial<SkillStats> = {}): SkillStats => ({
    casts: 4, castsPerSec: 0.5, castGapAvg: 2, castGapMax: 3.5, hits: 6, damage: 12000, normalAvg: 1000, critAvg: 3000,
    critRate: 0.25, max: 5000, dps: 800, activeCasts: 3, activeHits: 5, activeHitRate: 2.5, ...over,
});
const hit = (n: number, cc: number[] = [], tc: number[] = []): SkillHit => ({
    at: n, skillId: 1, damage: '1,000', crit: false, delayed: false,
    cond: cc.map(id => ({ id, name: `C${id}` })), targetCond: tc.map(id => ({ id, name: `T${id}` })),
});
const state = (conds: SkillGroupsState['groups'][0]['conds'] = []): SkillGroupsState => ({
    groups: [{ id: 'a', name: 'A', conds }, { id: 'b', name: 'B', conds: [] }], baseId: 'a',
});
const payload = (over: Partial<SkillPayload> = {}): SkillPayload => ({
    header: '單一技能分析（p1：Skill）', skillIcon: '/icons/skill/1.png', skills: null, startAt: 0, activeSec: 65, rangeSec: 125, stats: stats(), groups: state(), groupStats: [], split: null, hiddenCc: [], groupsT: 0, splitT: 0, hiddenT: 0,
    options: [{ side: 'self', ccId: 7, name: 'C7', icon: '', coverage: 0.5 }], condInfo: {}, hits: [hit(1, [7]), hit(2), hit(3, [7])], ...over,
});
const data = (p: SkillPayload) => ({ id: 's', title: 't', version: 1, payload: p });

let w: VueWrapper | null = null;
beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); w?.unmount(); w = null; document.body.innerHTML = ''; });
const mk = (p: SkillPayload | null) => mount(SkillView, {
    attachTo: document.body,
    props: { spec: { kind: 'skill', attackerId: 'p1', targetId: '', skillId: 1 } as never, data: p ? data(p) : null, opts: {} },
});
const rows = () => w!.findAll('[data-hit]');

const edits = <K extends 'splitEdit' | 'hiddenEdit'>(k: K) =>
    (w!.emitted('opts') ?? []).map(e => (e[0] as Record<string, unknown>)[k]).filter(Boolean) as Record<string, unknown>[];

const topH = () => parseFloat((w!.find('[data-top]').element as HTMLElement).style.height);
const drag = async (dy: number) => {
    const sp = w!.find('[data-splitter]');
    (sp.element as HTMLElement).setPointerCapture = () => undefined;
    await sp.trigger('pointerdown', { button: 0, clientY: 100, pointerId: 1 });
    await sp.trigger('pointermove', { clientY: 100 + dy, pointerId: 1 });
    await sp.trigger('pointerup', { pointerId: 1 });
};

describe('SkillView split', () => {
    it('defaults to 45% of the window height', () => {
        w = mk(payload());
        expect(topH()).toBeCloseTo(window.innerHeight * 0.45, 0);
    });

    it('drag changes the height and emits one debounced splitEdit', async () => {
        w = mk(payload());
        const before = topH();
        await drag(40);
        expect(topH()).toBeCloseTo(before + 40, 0);
        expect(edits('splitEdit')).toHaveLength(0);
        vi.advanceTimersByTime(150);
        const e = edits('splitEdit');
        expect(e).toHaveLength(1);
        expect(e[0].ratio as number).toBeCloseTo((before + 40) / window.innerHeight, 3);
        expect(typeof e[0].t).toBe('number');
    });

    it('initialises from the payload and follows a changed one', async () => {
        w = mk(payload({ split: 0.6 }));
        expect(topH()).toBeCloseTo(window.innerHeight * 0.6, 0);
        await w.setProps({ data: data(payload({ split: 0.3 })) });
        expect(topH()).toBeCloseTo(window.innerHeight * 0.3, 0);
    });

    it('a pending local split wins over a stale payload', async () => {
        w = mk(payload({ split: 0.6 }));
        await drag(40);
        const mid = topH();
        await w.setProps({ data: data(payload({ split: 0.2 })) });
        expect(topH()).toBe(mid);
    });

    it('clamps to [80, window - 120]', async () => {
        w = mk(payload());
        await drag(-100000);
        expect(topH()).toBe(80);
        await drag(100000);
        expect(topH()).toBe(window.innerHeight - 120);
    });

    it('double-click resets to the default', async () => {
        w = mk(payload());
        await drag(50);
        await w.find('[data-splitter]').trigger('dblclick');
        expect(topH()).toBeCloseTo(window.innerHeight * 0.45, 0);
        vi.advanceTimersByTime(150);
        expect(edits('splitEdit').at(-1)!.ratio as number).toBeCloseTo(0.45, 3);
    });

    it('ignores non-primary buttons', async () => {
        w = mk(payload());
        const before = topH();
        const sp = w.find('[data-splitter]');
        await sp.trigger('pointerdown', { button: 2, clientY: 100, pointerId: 1 });
        await sp.trigger('pointermove', { clientY: 160, pointerId: 1 });
        expect(topH()).toBe(before);
    });
});

describe('fmtCoverage', () => {
    it('floors, shows 100% only when exact, and <1% for a tiny share', () => {
        expect(fmtCoverage(1)).toBe('100%');
        expect(fmtCoverage(0.999)).toBe('99%');
        expect(fmtCoverage(0.9999999)).toBe('99%');
        expect(fmtCoverage(0.857)).toBe('85%');
        expect(fmtCoverage(0.29)).toBe('29%');
        expect(fmtCoverage(0.004)).toBe('<1%');
        expect(fmtCoverage(0)).toBe('0%');
    });
});

describe('SkillView per-side reset', () => {
    const both = () => payload({ hits: [hit(1, [5], [20]), hit(2, [9], [30]), hit(3)] });
    const heads = () => w!.findAll('[data-slot-head] img').map(i => i.attributes('title')?.split('　')[0]);

    it('resets only its own side and keeps the other side hidden', async () => {
        w = mk({ ...both(), hiddenCc: ['target:20', 'self:5', 'self:9'] });
        expect(w.find('[data-reset-side=target]').text()).toBe('重設（1）');
        expect(w.find('[data-reset-side=self]').text()).toBe('重設（2）');
        await w.find('[data-reset-side=self]').trigger('click');
        expect(heads()).toEqual(['T30', 'C5', 'C9']);
        expect(w.find('[data-reset-side=self]').exists()).toBe(false);
        vi.advanceTimersByTime(150);
        expect(edits('hiddenEdit').at(-1)!.ids).toEqual(['target:20']);
    });

    it('keeps a section header for a side whose columns are all hidden', () => {
        w = mk({ ...both(), hiddenCc: ['target:20', 'target:30'] });
        expect(w.find('[data-grid-head]').text()).toContain('目標');
        expect(w.find('[data-reset-side=target]').text()).toBe('重設（2）');
        expect(heads()).toEqual(['C5', 'C9']);
    });
});

describe('SkillView CC columns', () => {
    it('reset counts only hidden ids that match a column here', () => {
        w = mk(payload({ hiddenCc: ['self:5', 'self:99', 'target:77'], hits: [hit(1, [5, 9]), hit(2, [9]), hit(3, [5]), hit(4)] }));
        expect(w.find('[data-reset-side=self]').text()).toBe('重設（1）');
        expect(w.find('[data-reset-side=target]').exists()).toBe(false);
        w.unmount();
        w = mk(payload({ hiddenCc: ['self:99'], hits: [hit(1, [5]), hit(2)] }));
        expect(w.find('[data-reset-side=self]').exists()).toBe(false);
    });

    it('an every-hit status that is an active condition still gets a column', () => {
        w = mk(payload({ hits: [hit(1, [7, 8]), hit(2, [7, 8])], groups: state([{ side: 'self', ccId: 7, has: true }]) }));
        expect(w.findAll('[data-slot-head] img').map(i => i.attributes('title'))).toEqual(['C7　覆蓋率 100%']);
        expect(w.find('[data-slot-head]').classes()).toContain('colhl');
    });

    it('tooltip coverage ignores the only-match filter', async () => {
        w = mk(payload({ hits: [hit(1, [5, 9]), hit(2, [9]), hit(3, [5]), hit(4)], groups: state([{ side: 'self', ccId: 5, has: true }]) }));
        await w.find('[data-test=only-match]').setValue(true);
        expect(w.findAll('[data-slot-head] img').map(i => i.attributes('title'))).toContain('C9　覆蓋率 50%');
    });

    it('initialises hidden columns from the payload', () => {
        w = mk(payload({ hiddenCc: ['self:5'], hits: [hit(1, [5, 9]), hit(2, [9]), hit(3, [5]), hit(4)] }));
        expect(w.findAll('[data-slot-head] img').map(i => i.attributes('title'))).toEqual(['C9　覆蓋率 50%']);
    });

    it('picker coverage uses the same format', async () => {
        w = mk(payload({ options: [{ side: 'self', ccId: 7, name: 'C7', icon: '', coverage: 0.004 }] }));
        await w.find('[data-test=add-cond]').trigger('click');
        expect(w.find('[data-test=opt] .cov').text()).toBe('<1%');
    });

    const three = () => payload({ hits: [hit(1, [5, 9]), hit(2, [9]), hit(3, [5]), hit(4, [], [20])] });
    const heads = () => w!.findAll('[data-slot-head] img').map(i => i.attributes('title'));

    it('tooltip carries the name and coverage in header and cells', () => {
        w = mk(payload({ hits: [hit(1, [7]), hit(2, [7]), hit(3, [7]), hit(4)] }));
        expect(heads()).toEqual(['C7　覆蓋率 75%']);
        expect(rows()[0].find('[data-cell] img').attributes('title')).toBe('C7　覆蓋率 75%');
    });

    it('right-click on a header or a cell hides the column and emits hiddenEdit', async () => {
        w = mk(three());
        expect(w.findAll('[data-slot-head]')).toHaveLength(3);
        const ev = new MouseEvent('contextmenu', { cancelable: true, bubbles: true });
        w.find('[data-slot-head]').element.dispatchEvent(ev);
        await w.vm.$nextTick();
        expect(ev.defaultPrevented).toBe(true);
        expect(w.findAll('[data-slot-head]')).toHaveLength(2);
        await rows()[0].find('[data-cell]').trigger('contextmenu');
        expect(w.findAll('[data-slot-head]')).toHaveLength(1);
        vi.advanceTimersByTime(150);
        const e = edits('hiddenEdit');
        expect(e).toHaveLength(1);
        expect((e[0].ids as string[]).length).toBe(2);
        expect(typeof e[0].t).toBe('number');
    });

    it('reset shows only when something is hidden and clears the set', async () => {
        w = mk(three());
        expect(w.find('[data-reset-side=target]').exists()).toBe(false);
        await w.find('[data-slot-head]').trigger('contextmenu');
        expect(w.find('[data-reset-side=target]').text()).toBe('重設（1）');
        await w.find('[data-reset-side=target]').trigger('click');
        expect(w.find('[data-reset-side=target]').exists()).toBe(false);
        expect(w.findAll('[data-slot-head]')).toHaveLength(3);
        vi.advanceTimersByTime(150);
        expect(edits('hiddenEdit').at(-1)!.ids).toEqual([]);
    });

    it('an active-group condition column stays visible while hidden', () => {
        w = mk(payload({ hiddenCc: ['self:5', 'self:9', 'target:20'], hits: three().hits, groups: state([{ side: 'self', ccId: 5, has: true }]) }));
        expect(heads()).toEqual(['C5　覆蓋率 50%']);
    });
});

describe('SkillView', () => {
    it('is registered and shows the waiting state without data', () => {
        expect(CHART_VIEWS.skill).toBe(SkillView);
        w = mk(null);
        expect(w.text()).toContain('等待主視窗…');
    });

    it('shows the active and full duration, or a dash when active is null', () => {
        w = mk(payload());
        expect(w.find('.head').text()).toBe('單一技能分析（p1：Skill）　活躍 01:05／全場 02:05');
        w.unmount();
        w = mk(payload({ activeSec: null }));
        expect(w.find('.head').text()).toContain('活躍 —');
    });

    it('shows the skill icon and each hit time from the start', () => {
        w = mk(payload({ startAt: 100, hits: [hit(100), hit(161.25), hit(99)] }));
        expect(w.find('[data-skill-icon]').attributes('src')).toBe('/icons/skill/1.png');
        expect(rows().map(r => r.find('[data-time]').text())).toEqual(['0:00.0', '1:01.2', '0:00.0']);
    });

    it('shows the active hit rate as a percentage', () => {
        w = mk(payload({ stats: stats({ activeHitRate: 12.5 }) }));
        const s = w.findAll('[data-stat]').find(x => x.find('.k').text() === '活躍命中率')!;
        expect(s.find('.v').text()).toBe('1250%');
    });

    it('formats stats and shows - for nulls', () => {
        w = mk(payload({ stats: stats({ castsPerSec: null, castGapAvg: null, castGapMax: null, critRate: null, dps: null, activeHitRate: null }) }));
        const v = (k: string) => w!.findAll('[data-stat]').find(s => s.find('.k').text() === k)!.find('.v').text();
        expect(v('施放')).toBe('4');
        expect(v('每秒施放（活躍）')).toBe('-');
        expect(v('施放間隔（平均／最長）')).toBe('-');
        expect(v('爆擊率')).toBe('-');
        expect(v('DPS（活躍）')).toBe('-');
        expect(v('活躍命中率')).toBe('-');
        expect(w.findAll('[data-stat]')).toHaveLength(13);
    });

    it('renders hit statuses as icons with names in title', () => {
        w = mk(payload());
        const imgs = rows()[0].findAll('[data-cell] img');
        expect(imgs).toHaveLength(1);
        expect(imgs[0].attributes('src')).toBe('/icons/cc/7.png');
        expect(imgs[0].attributes('title')).toBe('C7　覆蓋率 66%');
        expect(rows()[1].findAll('[data-cell] img')).toHaveLength(0);
    });

    it('gives a status present on every hit no slot and no strip', () => {
        w = mk(payload({ hits: [hit(1, [7, 8]), hit(2, [7]), hit(3, [7])] }));
        expect(w.text()).not.toContain('常駐');
        expect(w.findAll('[data-slot-head] img').map(i => i.attributes('title'))).toEqual(['C8　覆蓋率 33%']);
    });

    it('orders slots target first, then self, each by coverage desc then id', () => {
        w = mk(payload({ hits: [hit(1, [5, 9], [20]), hit(2, [9, 3], [30, 20]), hit(3, [9, 3], []), hit(4, [], [])] }));
        const titles = w.findAll('[data-slot-head] img').map(i => i.attributes('title'));
        expect(titles).toEqual(['T20　覆蓋率 50%', 'T30　覆蓋率 25%', 'C9　覆蓋率 75%', 'C3　覆蓋率 50%', 'C5　覆蓋率 25%']);
    });

    it('renders an empty cell for an absent status and the same cell count on every row', () => {
        w = mk(payload({ hits: [hit(1, [5], [20]), hit(2, [9]), hit(3)] }));
        const n = w.findAll('[data-slot-head]').length;
        expect(n).toBe(3);
        for (const r of rows()) expect(r.findAll('[data-cell]')).toHaveLength(n);
        expect(rows()[2].findAll('[data-cell] img')).toHaveLength(0);
    });

    it('rows carry no skill name or skill icon', () => {
        w = mk(payload());
        expect(rows()[0].find('.dmg').text()).toBe('1,000');
        expect(rows()[0].find('.fixed img').exists()).toBe(false);
        expect(rows()[0].findAll('[data-cell]')).toHaveLength(1);
    });

    it('the all-skills timeline names the skill on every row and has no header icon, stats or comparison', () => {
        const skills = { 1: { name: '技能一', icon: '/icons/skill/1.png' }, 2: { name: '技能二', icon: '/icons/skill/2.png' } };
        w = mk(payload({ skillIcon: null, skills, stats: null, hits: [hit(1), { ...hit(2), skillId: 2 }] }));
        expect(w.find('[data-skill-icon]').exists()).toBe(false);
        expect(w.findAll('[data-stat]')).toHaveLength(0);
        expect(w.find('[data-test=cmp]').exists()).toBe(false);
        expect(w.find('[data-test=set-base]').exists()).toBe(false);
        expect(w.text()).not.toContain('基準');
        expect(w.findAll('[data-test=group]')).toHaveLength(2);
        expect(w.find('[data-grid-head]').text()).toContain('技能');
        expect(rows().map(r => r.find('[data-skill]').text())).toEqual(['技能一', '技能二']);
        expect(rows()[1].find('[data-skill] img').attributes('src')).toBe('/icons/skill/2.png');
    });

    it('the all-skills timeline starts with no group; a card click selects, a second one clears', async () => {
        const groups = state([{ side: 'self', ccId: 7, has: true }]);
        w = mk(payload({ skillIcon: null, skills: {}, stats: null, groups }));
        const dim = () => rows().map(r => r.classes('dim'));
        const only = () => (w!.find('[data-test=only-match]').element as HTMLInputElement).disabled;
        expect(dim()).toEqual([false, false, false]);
        expect(only()).toBe(true);
        await w.find('[data-test=group]').trigger('click');
        expect(dim()).toEqual([false, true, false]);
        expect(only()).toBe(false);
        await w.find('[data-test=cond]').trigger('click');
        expect(w.find('[data-test=group]').classes('on')).toBe(true);
        await w.find('[data-test=group]').trigger('click');
        expect(dim()).toEqual([false, false, false]);
    });

    it('empty list: no slots', () => {
        w = mk(payload({ hits: [] }));
        expect(w.findAll('[data-slot-head]')).toHaveLength(0);
        expect(rows()).toHaveLength(0);
    });

    it('single hit: every status is on every hit, so the grid is damage only', () => {
        w = mk(payload({ hits: [hit(1, [7], [20])] }));
        expect(w.findAll('[data-slot-head]')).toHaveLength(0);
        expect(rows()[0].findAll('[data-cell]')).toHaveLength(0);
    });

    it('highlights the active group columns, absent cells included (沒有 too)', () => {
        w = mk(payload({ groups: state([{ side: 'self', ccId: 7, has: false }]) }));
        const head = w.findAll('[data-slot-head]');
        expect(head).toHaveLength(1);
        expect(head[0].classes()).toContain('colhl');
        expect(rows()[1].find('[data-cell]').classes()).toContain('colhl');
        expect(rows()[0].find('[data-cell] img').classes()).toContain('hl');
    });

    it('header icon falls back to the status name, like the rows', async () => {
        w = mk(payload({ hits: [hit(1, [7]), hit(2, [], [])] }));
        await w.find('[data-slot-head] img').trigger('error');
        await rows()[0].find('[data-cell] img').trigger('error');
        expect(w.find('[data-slot-head] .si-miss').text()).toBe('C');
        expect(w.find('[data-slot-head] .si-miss').attributes('title')).toBe('C7　覆蓋率 50%');
        expect(rows()[0].find('[data-cell] .si-miss').text()).toBe('C');
    });

    it('labels both groups in the header and marks the divider on the second', () => {
        w = mk(payload({ hits: [hit(1, [5], [20]), hit(2)] }));
        expect(w.find('[data-grid-head]').text()).toContain('目標');
        expect(w.find('[data-grid-head]').text()).toContain('自身');
        expect(w.find('[data-grid-head]').text()).not.toContain('自己');
        expect(w.findAll('[data-hide-note]')).toHaveLength(2);
        expect(w.find('[data-hide-note]').text()).toBe('右鍵可以隱藏CC');
        expect(w.findAll('[data-slot-head]').map(c => c.classes('sep'))).toEqual([false, true]);
        expect(rows()[0].findAll('[data-cell]').map(c => c.classes('sep'))).toEqual([false, true]);
    });

    it('shows the damage text as given and a 爆 marker only for crits', () => {
        const h = hit(1);
        h.crit = true;
        w = mk(payload({ hits: [h, hit(2)] }));
        expect(rows()[0].find('.dmg').text()).toBe('1,000');
        expect(rows()[0].find('.crit').text()).toBe('爆');
        expect(rows()[1].find('.crit').text()).toBe('');
    });

    it('dims hits not matching the active group and can hide them', async () => {
        w = mk(payload({ groups: state([{ side: 'self', ccId: 7, has: true }]) }));
        expect(rows().map(r => r.classes('dim'))).toEqual([false, true, false]);
        await w.find('[data-test=only-match]').setValue(true);
        expect(rows()).toHaveLength(2);
    });

    it('emits one debounced groupsEdit and keeps the local state meanwhile', async () => {
        w = mk(payload());
        await w.find('[data-test=add-group]').trigger('click');
        expect(w.findAll('[data-test=group]')).toHaveLength(3);
        vi.advanceTimersByTime(149);
        expect(w.emitted('opts')).toBeUndefined();
        await w.find('[data-test=add-group]').trigger('click');
        vi.advanceTimersByTime(149);
        expect(w.emitted('opts')).toBeUndefined();
        vi.advanceTimersByTime(1);
        const ev = w.emitted('opts')!;
        expect(ev).toHaveLength(1);
        const edit = (ev[0][0] as { groupsEdit: { state: SkillGroupsState; t: number } }).groupsEdit;
        expect(edit.state.groups).toHaveLength(4);
        expect(typeof edit.t).toBe('number');
    });

    it('ignores a different incoming payload during a pending edit, then follows changes', async () => {
        w = mk(payload());
        await w.find('[data-test=add-group]').trigger('click');
        const renamed = state();
        renamed.groups[0].name = 'Z';
        await w.setProps({ data: data(payload({ groups: renamed })) });
        expect(w.findAll('[data-test=group]')).toHaveLength(3);
        expect(w.find('[data-test=group-name]').text()).toBe('A');
        vi.advanceTimersByTime(150);
        const edit = (w.emitted('opts')![0][0] as { groupsEdit: { state: SkillGroupsState } }).groupsEdit;
        expect(edit.state.groups).toHaveLength(3);
        const next = state();
        next.groups[0].name = 'Y';
        await w.setProps({ data: data(payload({ groups: next, groupsT: Date.now() })) });
        expect(w.findAll('[data-test=group]')).toHaveLength(2);
        expect(w.find('[data-test=group-name]').text()).toBe('Y');
    });

    it('flushes a pending edit on unmount, once, and on pagehide', async () => {
        w = mk(payload());
        const wrapper = w;
        await w.find('[data-test=add-group]').trigger('click');
        await w.find('.splitter').trigger('dblclick');
        wrapper.unmount();
        w = null;
        expect(wrapper.emitted('opts')!.map(e => Object.keys(e[0] as object)[0]).sort()).toEqual(['groupsEdit', 'splitEdit']);
        vi.advanceTimersByTime(1500);
        expect(wrapper.emitted('opts')).toHaveLength(2);
    });

    it('flushes pending edits on pagehide', async () => {
        w = mk(payload());
        await w.find('[data-test=add-group]').trigger('click');
        window.dispatchEvent(new Event('pagehide'));
        expect(w.emitted('opts')).toHaveLength(1);
    });

    it('ignores stale payloads until the echo, then adopts it', async () => {
        w = mk(payload({ split: 0.5, splitT: 10 }));
        await drag(40);
        vi.advanceTimersByTime(150);
        const sent = edits('splitEdit')[0];
        const mine = topH();
        await w.setProps({ data: data(payload({ split: 0.2, splitT: 5 })) });
        expect(topH()).toBe(mine);
        await w.setProps({ data: data(payload({ split: sent.ratio as number, splitT: sent.t as number })) });
        await w.setProps({ data: data(payload({ split: 0.3, splitT: (sent.t as number) + 5 })) });
        expect(topH()).toBeCloseTo(window.innerHeight * 0.3, 0);
    });

    it('a slow echo never reverts the UI in between', async () => {
        w = mk(payload({ split: 0.5, splitT: 10 }));
        await drag(40);
        vi.advanceTimersByTime(150);
        const sent = edits('splitEdit')[0];
        const mine = topH();
        await w.setProps({ data: data(payload({ split: 0.5, splitT: 10 })) });
        vi.advanceTimersByTime(3000);
        await w.vm.$nextTick();
        expect(topH()).toBe(mine);
        await w.setProps({ data: data(payload({ split: sent.ratio as number, splitT: sent.t as number })) });
        expect(topH()).toBe(mine);
    });

    it('adopts a rejection that carries a newer stored t', async () => {
        w = mk(payload({ split: 0.5, splitT: 10 }));
        await drag(40);
        vi.advanceTimersByTime(150);
        const sent = edits('splitEdit')[0];
        await w.setProps({ data: data(payload({ split: 0.2, splitT: (sent.t as number) + 50 })) });
        expect(topH()).toBeCloseTo(window.innerHeight * 0.2, 0);
    });

    it('splitter is keyboard accessible and ignores other pointers', async () => {
        w = mk(payload());
        const sp = w.find('[data-splitter]');
        expect(sp.attributes('tabindex')).toBe('0');
        const before = topH();
        await sp.trigger('keydown', { key: 'ArrowDown' });
        expect(topH()).toBe(before + 20);
        expect(sp.attributes('aria-valuenow')).toBe(String(Math.round(before + 20)));
        await sp.trigger('keydown', { key: 'ArrowUp' });
        expect(topH()).toBe(before);
        (sp.element as HTMLElement).setPointerCapture = () => undefined;
        await sp.trigger('pointerdown', { button: 0, clientY: 100, pointerId: 1 });
        await sp.trigger('pointermove', { clientY: 160, pointerId: 2 });
        expect(topH()).toBe(before);
    });

    it('falls back to the base group when the active one disappears', async () => {
        w = mk(payload());
        await w.findAll('[data-test=group-title]')[1].trigger('click');
        expect(w.findAll('[data-test=group]')[1].classes('on')).toBe(true);
        const only = { groups: [state().groups[0]], baseId: 'a' };
        await w.setProps({ data: data(payload({ groups: only })) });
        expect(w.findAll('[data-test=group]')[0].classes('on')).toBe(true);
    });
});
