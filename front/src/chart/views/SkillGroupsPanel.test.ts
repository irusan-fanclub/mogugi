// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, VueWrapper } from '@vue/test-utils';
import StatusPickerPopover from './StatusPickerPopover.vue';
import SkillGroupsPanel from './SkillGroupsPanel.vue';
import { MAX_GROUPS, type GroupStats, type SkillGroupsState } from '@/lib/skillAnalysis';
import type { SkillCondOption } from '@/desktop/windows/skillPayload';

const st = (n: number, baseIdx = 0): SkillGroupsState => {
    const groups = Array.from({ length: n }, (_, i) => ({ id: `g${i + 1}`, name: `組別${i + 1}`, conds: [] as SkillGroupsState['groups'][0]['conds'] }));
    return { groups, baseId: groups[baseIdx].id };
};
const stat = (id: string, over: Partial<GroupStats> = {}): GroupStats => ({
    id, hits: 10, casts: 5, normalAvg: 1000, critAvg: 2000, critRate: 0.25, max: 5000, share: 0.5,
    normalDiff: null, critDiff: null, ...over,
});
const opts: SkillCondOption[] = [
    { side: 'self', ccId: 7, name: '覺醒', icon: '', coverage: 0.4 },
    { side: 'target', ccId: 9, name: '破甲', icon: '', coverage: 0 },
];

let w: VueWrapper | null = null;
afterEach(() => { w?.unmount(); w = null; document.body.innerHTML = ''; });
const mk = (state: SkillGroupsState, stats?: GroupStats[], activeId = 'g1') => {
    w = mount(SkillGroupsPanel, {
        attachTo: document.body,
        props: { state, stats: stats ?? state.groups.map(g => stat(g.id)), options: opts, activeId },
    });
    return w;
};
const last = () => (w!.emitted('change')!.at(-1) as [SkillGroupsState])[0];

describe('SkillGroupsPanel', () => {
    it('shows stored condition names from condInfo and splits the menu by side', async () => {
        const s = st(1);
        s.groups[0].conds = [{ side: 'self', ccId: 77, has: true }];
        w = mount(SkillGroupsPanel, {
            attachTo: document.body,
            props: { state: s, stats: [stat('g1')], options: opts, condInfo: { 77: { name: '遠方', icon: '/i/77.png' } }, activeId: 'g1' },
        });
        expect(w.find('[data-test=cond]').html()).not.toContain('#77');
        await w.find('[data-test=add-cond]').trigger('click');
        expect(w.findAll('[data-test=opt-head]').map(h => h.text())).toEqual(['自身', '目標']);
    });

    it('adds a group, and disables the button at the limit', async () => {
        mk(st(3));
        await w!.find('[data-test=add-group]').trigger('click');
        expect(last().groups).toHaveLength(4);
        w!.unmount();
        mk(st(MAX_GROUPS));
        expect(w!.find('[data-test=add-group]').attributes('disabled')).toBeDefined();
    });

    it('toggles has on a condition chip and removes it', async () => {
        const s = st(2);
        s.groups[0].conds = [{ side: 'self', ccId: 7, has: true }];
        mk(s);
        expect(w!.find('[data-test=cond]').text()).toContain('自身');
        await w!.find('[data-test=cond]').trigger('click');
        expect(last().groups[0].conds[0].has).toBe(false);
        await w!.find('[data-test=cond-rm]').trigger('click');
        expect(last().groups[0].conds).toHaveLength(0);
    });

    it('shows condition and menu status as icons with the name in title', async () => {
        const s = st(2);
        s.groups[0].conds = [{ side: 'self', ccId: 7, has: true }];
        mk(s);
        const ic = w!.find('[data-test=cond] img');
        expect(ic.attributes('src')).toBe('/icons/cc/7.png');
        expect(ic.attributes('title')).toBe('覺醒');
        expect(w!.find('[data-test=cond]').text()).not.toContain('覺醒');
        await w!.find('[data-test=add-cond]').trigger('click');
        const o = w!.findAll('[data-test=opt]')[1];
        expect(o.find('img').attributes('title')).toBe('破甲');
        expect(o.text()).toContain('破甲');
    });

    it('adds a condition from the menu, zero coverage included', async () => {
        mk(st(2));
        await w!.find('[data-test=add-cond]').trigger('click');
        const items = w!.findAll('[data-test=opt]');
        expect(items).toHaveLength(2);
        expect(items[1].text()).toContain('0%');
        await items[1].trigger('click');
        expect(last().groups[0].conds).toEqual([{ side: 'target', ccId: 9, has: true }]);
    });

    it('reorders by pointer drag', async () => {
        mk(st(3));
        const handle = w!.findAll('[data-test=handle]')[0];
        await handle.trigger('pointerdown', { clientX: 1, clientY: 1 });
        const cols = w!.findAll('[data-test=group]');
        await cols[2].trigger('pointermove');
        await cols[2].trigger('pointerup');
        expect(last().groups.map(g => g.id)).toEqual(['g2', 'g3', 'g1']);
    });

    it('emits nothing for a click on the handle without moving', async () => {
        mk(st(3));
        const handle = w!.findAll('[data-test=handle]')[1];
        await handle.trigger('pointerdown');
        await handle.trigger('pointerup');
        expect(w!.emitted('change')).toBeUndefined();
    });

    it('pointercancel aborts the drag and removes the window listeners', async () => {
        const spy = vi.spyOn(window, 'removeEventListener');
        mk(st(3));
        const cols = w!.findAll('[data-test=group]');
        await w!.findAll('[data-test=handle]')[0].trigger('pointerdown');
        await cols[2].trigger('pointercancel');
        expect(spy.mock.calls.map(c => c[0])).toEqual(expect.arrayContaining(['pointermove', 'pointerup', 'pointercancel']));
        await cols[2].trigger('pointerup');
        expect(w!.emitted('change')).toBeUndefined();
        spy.mockRestore();
    });

    it('unmounting mid-drag removes the window listeners', async () => {
        const spy = vi.spyOn(window, 'removeEventListener');
        mk(st(3));
        await w!.findAll('[data-test=handle]')[0].trigger('pointerdown');
        w!.unmount();
        expect(spy.mock.calls.map(c => c[0])).toEqual(expect.arrayContaining(['pointermove', 'pointerup', 'pointercancel']));
        spy.mockRestore();
    });

    it('removing the base group makes the last group the base', async () => {
        mk(st(3));
        await w!.findAll('[data-test=group-rm]')[0].trigger('click');
        expect(last().baseId).toBe('g3');
        expect(last().groups).toHaveLength(2);
    });

    it('sets base and renames on double click', async () => {
        mk(st(3));
        await w!.findAll('[data-test=set-base]')[0].trigger('click');
        expect(last().baseId).toBe('g2');
        await w!.findAll('[data-test=group-name]')[1].trigger('dblclick');
        const input = w!.find('[data-test=name-input]');
        await input.setValue('新名');
        await input.trigger('keydown.enter');
        expect(last().groups[1].name).toBe('新名');
    });

    it('selects a group by its title', async () => {
        mk(st(2));
        await w!.findAll('[data-test=group-title]')[1].trigger('click');
        expect(w!.emitted('select')![0]).toEqual(['g2']);
    });
    it('selects a group from anywhere on its block', async () => {
        mk(st(2));
        await w!.findAll('[data-test=group]')[1].find('.conds').trigger('click');
        expect(w!.emitted('select')![0]).toEqual(['g2']);
    });
    it('selects a group from its column header in the table', async () => {
        mk(st(3));
        await w!.findAll('[data-test=cmp-head]')[2].trigger('click');
        expect(w!.emitted('select')![0]).toEqual(['g3']);
    });
    it('deleting a group does not select it', async () => {
        mk(st(3));
        await w!.findAll('[data-test=group-rm]')[1].trigger('click');
        expect(w!.emitted('select')).toBeUndefined();
    });

    it('shows diffs as rounded percent and em dash for null', () => {
        mk(st(3), [
            stat('g1'),
            stat('g2', { normalDiff: 0.2, critDiff: -0.001 }),
            stat('g3', { normalDiff: null, critDiff: -0.05 }),
        ]);
        const t = w!.find('[data-test=cmp]').text();
        expect(t).toContain('+20%');
        expect(t).toContain('-5%');
        expect(t).not.toContain('-0%');
        expect(w!.findAll('[data-test=diff]').some(d => d.text() === '—')).toBe(true);
    });
    it('lays each side out as a grid container holding all its options, and closes on Esc', async () => {
        mk(st(1));
        await w!.find('[data-test=add-cond]').trigger('click');
        const grids = w!.findAll('[data-test=opt-grid]');
        expect(grids).toHaveLength(2);
        expect(grids.reduce((n, g) => n + g.findAll('[data-test=opt]').length, 0)).toBe(opts.length);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await w!.vm.$nextTick();
        expect(w!.find('.menu').exists()).toBe(false);
    });
    it('flips the menu above the button when there is no room below, and closes on scroll', async () => {
        mk(st(1));
        window.innerHeight = 600;
        const btn = w!.find('[data-test=add-cond]').element as HTMLElement;
        btn.getBoundingClientRect = () => ({ left: 10, right: 60, top: 560, bottom: 580, width: 50, height: 20, x: 10, y: 560, toJSON: () => ({}) });
        await w!.find('[data-test=add-cond]').trigger('click');
        const style = (w!.find('.menu').element as HTMLElement).style;
        expect(style.bottom).toBe('44px');
        expect(style.top).toBe('');
        document.dispatchEvent(new Event('scroll'));
        await w!.vm.$nextTick();
        expect(w!.find('.menu').exists()).toBe(false);
    });
    it('closes the + 條件 menu on an outside click, not on a click inside it', async () => {
        mk(st(1));
        await w!.find('[data-test=add-cond]').trigger('click');
        expect(w!.find('.menu').exists()).toBe(true);
        w!.find('.menu').element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await w!.vm.$nextTick();
        expect(w!.find('.menu').exists()).toBe(true);
        document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await w!.vm.$nextTick();
        expect(w!.find('.menu').exists()).toBe(false);
    });
    const names = () => w!.findAll('[data-test=opt]').map(o => o.attributes('title')!.split('　')[0]);
    const search = async (q: string) => { await w!.find('[data-test=picker-search]').setValue(q); };
    it('focuses the picker search on open and filters by name or id digits, hiding empty sections', async () => {
        mk(st(1));
        await w!.find('[data-test=add-cond]').trigger('click');
        expect(document.activeElement).toBe(w!.find('[data-test=picker-search]').element);
        const all = names().length;
        expect(all).toBe(opts.length);
        const first = opts[0];
        await search(first.name.toUpperCase());
        expect(names()).toContain(first.name);
        await search(String(first.ccId));
        expect(names()).toContain(first.name);
        const other = opts.find(o => o.side !== first.side)!;
        await search(other.name);
        expect(w!.findAll('[data-test=opt-head]').length).toBeLessThan(2);
        await search('zzzz-none');
        expect(w!.find('[data-test=no-match]').text()).toBe('沒有符合的狀態');
        expect(w!.findAll('[data-test=opt-head]')).toHaveLength(0);
    });
    it('Esc clears the search first, then closes the picker', async () => {
        mk(st(1));
        await w!.find('[data-test=add-cond]').trigger('click');
        await search('x');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await w!.vm.$nextTick();
        expect((w!.find('[data-test=picker-search]').element as HTMLInputElement).value).toBe('');
        expect(w!.find('.menu').exists()).toBe(true);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await w!.vm.$nextTick();
        expect(w!.find('.menu').exists()).toBe(false);
    });
    it('tiles show only the percentage; title and caption explain it', async () => {
        mk(st(1));
        await w!.find('[data-test=add-cond]').trigger('click');
        const o = w!.findAll('[data-test=opt]').find(x => x.attributes('title')!.startsWith('覺醒'))!;
        expect(o.attributes('title')).toBe('覺醒　覆蓋率 40%');
        expect(o.find('.cov').text()).toBe('40%');
        expect(w!.find('[data-test=picker-caption]').text()).toBe('％ 為命中覆蓋率');
    });
    it('uses the shared StatusPickerPopover', async () => {
        mk(st(1));
        await w!.find('[data-test=add-cond]').trigger('click');
        expect(w!.findComponent(StatusPickerPopover).exists()).toBe(true);
    });
});
