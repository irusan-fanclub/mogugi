// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vitest';
import { mount, VueWrapper } from '@vue/test-utils';
import type { ConditionPayload, StatusRow } from '@/desktop/windows/conditionPayload';
import ConditionView from './ConditionView.vue';
import StatusPickerPopover from './StatusPickerPopover.vue';

const row = (ccId: number, over: Partial<StatusRow> = {}, stats: Partial<StatusRow['stats']> = {}): StatusRow => ({
    ccId, name: `S${ccId}`, icon: `/i/${ccId}.png`, color: 'var(--c-lane-1)',
    segs: [{ a: 110, b: 130, by: 'Hero' }], gaps: [[130, 150]],
    stats: { n: 1, covAll: 0.5, covActive: 0.5, maxGap: 20, first: 110, ...stats }, ...over,
});
const mk = (over: Partial<ConditionPayload> = {}): ConditionPayload => ({
    player: 'Hero', classKey: '3', className: '旋律人偶師', win: [100, 500], fightStart: 100,
    rangeSec: 400, activeSec: 380, invincible: [[200, 240]], rows: [row(1), row(2)],
    options: [{ ccId: 9, name: 'Nine', icon: '/i/9.png', n: 3, covActive: 0.25 }], ...over,
});
const mount1 = (p: ConditionPayload | null, range: { min: number; max: number } | null = null) => mount(ConditionView, {
    props: {
        spec: { kind: 'condition' as const, attackerId: 'p1' }, opts: {}, range,
        data: p && { id: 'c', title: 't', version: 1, payload: p },
    },
    attachTo: document.body,
});

let w: VueWrapper | null = null;
afterEach(() => { w?.unmount(); w = null; });

describe('ConditionView', () => {
    it('waits for the main window when there is no payload', () => {
        w = mount1(null);
        expect(w.text()).toContain('等待主視窗…');
    });

    it('shows the header with player, class and active time', () => {
        w = mount1(mk());
        const t = w.find('[data-test=head]').text();
        expect(t).toContain('Hero');
        expect(t).toContain('秘法：旋律人偶師（清單依秘法記住）');
        expect(t).toContain('活躍 06:20／全場 06:40');
        w.unmount();
        w = mount1(mk({ activeSec: null }));
        expect(w.find('[data-test=head]').text()).toContain('活躍 —');
    });

    it('tells when nothing is picked', () => {
        w = mount1(mk({ rows: [] }));
        expect(w.text()).toContain('還沒挑選狀態。按下方「+ 加狀態」從這個角色出現過的狀態裡挑，或按「重設」改用戰鬥分頁的自身 CC 清單。');
    });

    it('colours coverage by threshold and shows dashes for null', () => {
        w = mount1(mk({ rows: [
            row(1, {}, { covAll: 0.61, covActive: 0.55 }),
            row(2, {}, { covAll: 0.1, covActive: null, maxGap: null }),
        ] }));
        const [r1, r2] = w.findAll('[data-test=row]');
        expect(r1.find('[data-test=cov-all]').classes()).toContain('ok');
        expect(r1.find('[data-test=cov-active]').classes()).toContain('warn');
        expect(r2.find('[data-test=cov-all]').classes()).toContain('err');
        expect(r2.find('[data-test=cov-active]').text()).toBe('—');
        expect(r2.find('[data-test=max-gap]').text()).toBe('—');
        expect(r1.find('[data-test=max-gap]').text()).toBe('20.0s');
    });

    it('formats long gaps as m:ss', () => {
        w = mount1(mk({ rows: [row(1, {}, { maxGap: 75 })] }));
        expect(w.find('[data-test=max-gap]').text()).toBe('1:15');
    });

    it('hides gap markers when the toolbar toggle is off', async () => {
        w = mount1(mk());
        expect(w.findAll('[data-test=gap]').length).toBe(2);
        await w.find('[data-test=gaps-toggle]').setValue(false);
        expect(w.findAll('[data-test=gap]').length).toBe(0);
    });

    it('shows the status icon with its name in title, in rows and the menu', async () => {
        w = mount1(mk());
        const ic = w.find('[data-test=row] img');
        expect(ic.attributes('src')).toBe('/i/1.png');
        expect(ic.attributes('title')).toBe('S1');
        await w.find('[data-test=add-btn]').trigger('click');
        expect(w.find('[data-test=opt] img').attributes('title')).toBe('Nine');
    });

    it('adding from the menu emits the pick order plus the new id, and closes the menu', async () => {
        w = mount1(mk());
        expect(w.find('[data-test=menu]').exists()).toBe(false);
        await w.find('[data-test=add-btn]').trigger('click');
        expect(w.find('[data-test=opt]').text()).toBe('Nine25%');
        expect(w.find('[data-test=opt]').attributes('title')).toBe('Nine　活躍覆蓋 25%');
        expect(w.find('[data-test=picker-caption]').text()).toBe('％ 為活躍覆蓋');
        await w.find('[data-test=opt]').trigger('click');
        const ev = w.emitted('opts')!;
        expect(ev).toHaveLength(1);
        const e = (ev[0][0] as { pickEdit: { key: string; ids: number[]; t: number } }).pickEdit;
        expect(e).toMatchObject({ key: '3', ids: [1, 2, 9] });
        expect(e.t).toBeGreaterThan(0);
        expect(w.find('[data-test=menu]').exists()).toBe(false);
    });

    it('says nothing was seen when there are no rows and no options', async () => {
        w = mount1(mk({ options: [], rows: [] }));
        await w.find('[data-test=add-btn]').trigger('click');
        expect(w.find('[data-test=menu]').text()).toContain('這個角色沒有出現過狀態');
    });

    it('closes the menu on an outside click and says so when nothing is left', async () => {
        w = mount1(mk({ options: [] }));
        await w.find('[data-test=add-btn]').trigger('click');
        expect(w.find('[data-test=menu]').text()).toContain('全部都已加入');
        document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await w.vm.$nextTick();
        expect(w.find('[data-test=menu]').exists()).toBe(false);
    });

    it('uses the shared picker with search, and 重設 clears this class picks', async () => {
        w = mount1(mk());
        await w.find('[data-test=add-btn]').trigger('click');
        expect(w.findComponent(StatusPickerPopover).exists()).toBe(true);
        await w.find('[data-test=picker-search]').setValue('zzz');
        expect(w.find('[data-test=no-match]').text()).toBe('沒有符合的狀態');
        await w.find('[data-test=picker-search]').setValue('9');
        expect(w.findAll('[data-test=opt]')).toHaveLength(1);
        await w.find('[data-test=picks-reset]').trigger('click');
        const e = (w.emitted('opts')!.at(-1)![0] as { pickEdit: { key: string; ids: number[] | null; t: number } }).pickEdit;
        expect(e).toMatchObject({ key: '3', ids: null });
        expect(e.t).toBeGreaterThan(0);
    });

    it('removing emits the list without that id', async () => {
        w = mount1(mk());
        await w.findAll('[data-test=rm]')[0].trigger('click');
        expect((w.emitted('opts')![0][0] as { pickEdit: { ids: number[] } }).pickEdit.ids).toEqual([2]);
    });

    it('sorts only inside the window', async () => {
        w = mount1(mk({ rows: [
            row(1, { name: 'B' }, { covActive: 0.2, first: 30 }),
            row(2, { name: 'A' }, { covActive: 0.9, first: null }),
            row(3, { name: 'C' }, { covActive: null, first: 10 }),
        ] }));
        const names = () => w!.findAll('[data-test=row] [data-test=name]').map(e => e.text());
        expect(names()).toEqual(['B', 'A', 'C']);
        await w.find('[data-test=sort-cov]').trigger('click');
        expect(names()).toEqual(['A', 'B', 'C']);
        await w.find('[data-test=sort-first]').trigger('click');
        expect(names()).toEqual(['C', 'B', 'A']);
        await w.find('[data-test=sort-name]').trigger('click');
        expect(names()).toEqual(['A', 'B', 'C']);
        expect(w.emitted('opts')).toBeUndefined();
    });

    const rect = (el: Element) => { el.getBoundingClientRect = () => ({ left: 100, width: 400, top: 0, height: 50, right: 500, bottom: 50, x: 100, y: 0, toJSON: () => ({}) }); };
    const drag = async (from: number, to: number) => {
        const tr = w!.findAll('[data-test=track]')[0];
        rect(tr.element);
        await tr.trigger('pointerdown', { clientX: from });
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: to }));
        window.dispatchEvent(new MouseEvent('pointerup', { clientX: to }));
    };

    it('drag-zooms to an absolute seconds range', async () => {
        w = mount1(mk());
        await drag(200, 300);
        expect(w.emitted('range')).toEqual([[{ min: 200, max: 300 }]]);
    });

    it('ignores a drag started with a non-primary button', async () => {
        w = mount1(mk());
        const tr = w.findAll('[data-test=track]')[0];
        rect(tr.element);
        await tr.trigger('pointerdown', { clientX: 200, button: 2 });
        window.dispatchEvent(new MouseEvent('pointerup', { clientX: 300 }));
        expect(w.emitted('range')).toBeUndefined();
    });

    it('maps the drag with the window captured at pointerdown', async () => {
        w = mount1(mk());
        const tr = w.findAll('[data-test=track]')[0];
        rect(tr.element);
        await tr.trigger('pointerdown', { clientX: 200, button: 0 });
        await w.setProps({ data: { id: 'c', title: 't', version: 2, payload: mk({ win: [1000, 1400] }) } });
        window.dispatchEvent(new MouseEvent('pointerup', { clientX: 300 }));
        expect(w.emitted('range')).toEqual([[{ min: 200, max: 300 }]]);
    });

    it('ignores drags of 8 px or less', async () => {
        w = mount1(mk());
        await drag(200, 208);
        expect(w.emitted('range')).toBeUndefined();
    });

    it('reset zoom emits null', async () => {
        w = mount1(mk());
        await w.find('[data-test=reset]').trigger('click');
        expect(w.emitted('range')).toEqual([[null]]);
    });

    it('tooltip shows name, relative times and the caster', async () => {
        w = mount1(mk({ fightStart: 100, rows: [row(1, { segs: [{ a: 160, b: 175.5, by: '' }] })] }));
        await w.find('[data-test=seg]').trigger('mouseenter', { clientX: 5, clientY: 5 });
        const t = w.find('[data-test=tip]').text();
        expect(t).toContain('S1');
        expect(t).toContain('1:00 → 1:15');
        expect(t).toContain('持續 15.5s');
        expect(t).toContain('施加者：未知');
    });

    it('with no window it keeps the rows and shows a dim no-data note', () => {
        w = mount1(mk({ win: null, rows: [row(1, { segs: [], gaps: [] })] }));
        expect(w.findAll('[data-test=row]')).toHaveLength(1);
        expect(w.find('[data-test=seg]').exists()).toBe(false);
        expect(w.text()).toContain('沒有資料');
    });

    it('falls back to the window start when there is no fight start', async () => {
        w = mount1(mk({ fightStart: null, rows: [row(1, { segs: [{ a: 160, b: 170, by: 'x' }] })] }));
        await w.find('[data-test=seg]').trigger('mouseenter', { clientX: 1, clientY: 1 });
        expect(w.find('[data-test=tip]').text()).toContain('1:00 → 1:10');
    });
});
