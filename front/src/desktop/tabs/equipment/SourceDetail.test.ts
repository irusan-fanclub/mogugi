// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import SourceDetail from './SourceDetail.vue';
import type { GearGroup, GearRow } from '@/lib/gearModel';

const row = (over: Partial<GearRow>): GearRow => (
    { key: 'farm:0', label: '農場', name: '示範模型', inBase: false, stats: {}, unmapped: 0, covered: false, pet: false, ...over });
const mountDetail = (rows: GearRow[]) => {
    const group: GearGroup = { id: 'farm', label: '農場物品', inBase: false, rows, sum: {} };
    return mount(SourceDetail, { props: { group, tip: null, farm: null, skills: null, runes: null, worn: true } });
};
const detail = (rows: GearRow[]) => mountDetail(rows).findAll('[data-source-row]');

describe('SourceDetail', () => {
    it('dims a farm model that a better one overrides, and says so', () => {
        const [used, covered] = detail([
            row({ stats: { str: 7 } }),
            row({ key: 'farm:1', label: '農場（有更高的，未生效）', name: '被蓋過的模型', covered: true }),
        ]);
        expect(used!.text()).toContain('力量 7');
        expect(used!.classes()).not.toContain('dim');
        expect(covered!.classes()).toContain('dim');
        expect(covered!.text()).toContain('被蓋過的模型');
        expect(covered!.text()).toContain('有更高的，未生效');
        expect(covered!.text()).not.toContain('—');
        expect(covered!.text().split('有更高的，未生效')).toHaveLength(2);
    });

    it('lists the models first, then the pet house slots under their own heading', () => {
        const view = mountDetail([
            row({ key: 'farm:0', label: '寵物小屋（沒有寵物）', name: '示範小屋 第 1 格：力量 +5', pet: true }),
            row({ key: 'farm:1', stats: { str: 7 } }),
        ]);
        const [model, pet] = view.findAll('[data-source-row]');
        expect(model!.text()).toContain('示範模型');
        expect(model!.text()).not.toContain('農場');
        expect(pet!.text()).toContain('寵物小屋（沒有寵物）');
        expect(pet!.text()).toContain('示範小屋 第 1 格：力量 +5');
        expect(pet!.classes()).toContain('dim');
        expect(view.findAll('h4').map(h => h.text())).toEqual(['寵物小屋']);
        expect(view.html().indexOf('<h4')).toBeGreaterThan(view.html().indexOf('示範模型'));
        expect(mountDetail([row({ stats: { str: 7 } })]).findAll('h4')).toEqual([]);
    });
});
