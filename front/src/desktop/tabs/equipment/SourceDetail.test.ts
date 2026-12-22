// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import SourceDetail from './SourceDetail.vue';
import type { GearGroup, GearRow } from '@/lib/gearModel';

const row = (over: Partial<GearRow>): GearRow => (
    { key: 'farm:0', label: '農場', name: '示範模型', inBase: false, stats: {}, unmapped: 0, covered: false, ...over });
const detail = (rows: GearRow[]) => {
    const group: GearGroup = { id: 'farm', label: '農場物品', inBase: false, rows, sum: {} };
    return mount(SourceDetail, { props: { group, tip: null, farm: null, skills: null, runes: null, worn: true } })
        .findAll('[data-source-row]');
};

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
    });
});
