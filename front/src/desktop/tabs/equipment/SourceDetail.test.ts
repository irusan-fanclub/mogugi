// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import SourceDetail from './SourceDetail.vue';
import type { GearGroup, GearRow } from '@/lib/gearModel';
import { resetSettingsForTest, saveSetting } from '@/lib/settingsStorage';

const row = (over: Partial<GearRow>): GearRow => (
    { key: 'farm:0', label: '農場', name: '示範模型', stats: {}, unmapped: 0, covered: false, pet: false, ...over });
const mountDetail = (rows: GearRow[]) => {
    const group: GearGroup = { id: 'farm', label: '農場物品', rows, sum: {} };
    return mount(SourceDetail, { props: { group, tip: null, farm: null, skills: null, runes: null, worn: true } });
};
const detail = (rows: GearRow[]) => mountDetail(rows).findAll('[data-source-row]');

describe('SourceDetail', () => {
    beforeEach(() => saveSetting('equipmentOpenLists', ['farm']));
    afterEach(resetSettingsForTest);

    it('dims a farm model that a better one overrides, and says so', () => {
        const [used, covered] = detail([
            row({ stats: { str: 7 } }),
            row({ key: 'farm:1', label: '農場（有更高的，未生效）', name: '被蓋過的模型', covered: true, state: '有更高的，未生效' }),
        ]);
        expect(used!.text()).toContain('力量 7');
        expect(used!.classes()).not.toContain('dim');
        expect(covered!.classes()).toContain('dim');
        expect(covered!.text()).toContain('被蓋過的模型');
        expect(covered!.text()).toContain('有更高的，未生效');
        expect(covered!.text()).not.toContain('—');
        // The name comes first, so that all names line up; the state is dim on the right.
        expect(covered!.findAll(':scope > span').map(s => s.text())).toEqual(['被蓋過的模型', '有更高的，未生效']);
        expect(covered!.findAll(':scope > span')[1]!.classes()).toContain('dim');
    });

    it('lists the awakenings of an echo stone, and has no such heading without one', () => {
        const stone = (over: Partial<GearRow>) => mount(SourceDetail, { props: {
            row: row({ key: 'p:62', pocket: 62, label: '回音石', name: '示範回音石', ...over }), tip: null, farm: null, skills: null, runes: null, worn: true,
        } });
        const view = stone({ awakening: [{ name: '示範冷卻時間減少', value: '-19秒', level: 19 }] });
        expect(view.findAll('h4').map(h => h.text())).toEqual(['覺醒能力']);
        expect(view.findAll('[data-awakening] > span').map(s => s.text())).toEqual(['示範冷卻時間減少　等級 19', '-19秒']);
        expect(stone({}).find('h4').exists()).toBe(false);
    });

    it('does not dim a house slot whose pet gives an effect without a stat column', () => {
        const [slot] = detail([row({ name: '示範小屋 第 1 格：音樂增益效果 +5', pet: true, unmapped: 1 })]);
        expect(slot!.classes()).not.toContain('dim');
    });

    it('lists the models first, then the pet house slots under their own heading', () => {
        const view = mountDetail([
            row({ key: 'farm:0', label: '寵物小屋（沒有寵物）', name: '示範小屋 第 1 格：力量 +5', pet: true, state: '沒有寵物' }),
            row({ key: 'farm:1', stats: { str: 7 } }),
            row({ key: 'farm:2', label: '寵物小屋', name: '示範小屋 第 2 格：敏捷 +3', stats: { dex: 3 }, pet: true }),
        ]);
        const [model, empty, used] = view.findAll('[data-source-row]');
        expect(model!.text()).toContain('示範模型');
        expect(model!.text()).not.toContain('農場');
        expect(empty!.findAll(':scope > span').map(s => s.text())).toEqual(['示範小屋 第 1 格：力量 +5', '沒有寵物']);
        expect(empty!.classes()).toContain('dim');
        // The name already tells the effect.
        expect(used!.findAll(':scope > span').map(s => s.text())).toEqual(['示範小屋 第 2 格：敏捷 +3', '']);
        expect(view.findAll('h4').map(h => h.text())).toEqual(['寵物小屋']);
        expect(view.html().indexOf('<h4')).toBeGreaterThan(view.html().indexOf('示範模型'));
        const plain = mountDetail([row({ stats: { str: 7 } })]);
        expect(plain.findAll('h4')).toEqual([]);
    });
});
