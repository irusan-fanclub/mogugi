// @vitest-environment happy-dom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { defineComponent, h, nextTick } from 'vue';
import { mount, VueWrapper } from '@vue/test-utils';
import EquipmentTab from './EquipmentTab.vue';
import DContextMenu from '../../ui/DContextMenu.vue';
import { useContextMenu } from '../../ui/useContextMenu';
import { useToast } from '../../ui/useToast';
import {
    db, itemNameMap, ownerCharacterName, ownerEquipment, ownerFarm, ownerProfile, ownerStats, ownerTotems, skillNameMap,
} from '@/store';
import { encodeGear } from '@/lib/gearCode';
import { resetSettingsForTest, settingsStorage } from '@/lib/settingsStorage';

vi.mock('@/lib/gearCode', async importOriginal => {
    const real = await importOriginal<typeof import('@/lib/gearCode')>();
    return { ...real, encodeGear: vi.fn(real.encodeGear) };
});
const realEncode = (await vi.importActual<typeof import('@/lib/gearCode')>('@/lib/gearCode')).encodeGear;

const worn = (pocket: number, id: number, over: Record<string, unknown> = {}) =>
    ({ pocket, eid: `e${pocket}`, item: { id, defense: 7, protection: 3, ...over } }) as never;
const totem = (eid: string, id: number, metadata: string) => ({ pocket: 2, eid, item: { id, metadata } }) as never;
const panel = (over: Record<string, unknown> = {}) => ({ level: 200, cumulatedLevel: 100, charType: 8002, ...over }) as never;
const profile = (over: Record<string, unknown> = {}) => ({ titles: null, talent: null, multiClass: null, ...over }) as never;
const arcana = (currentClassId: number) => ({ currentClassId, classes: [{ classId: currentClassId, exp: 0, arcanaLevel: 1 }] });

let w: VueWrapper | null = null;
function mountTab() {
    w = mount(defineComponent({ setup: () => () => [h(EquipmentTab), h(DContextMenu)] }), { attachTo: document.body });
}
beforeEach(() => {
    resetSettingsForTest();
    vi.mocked(encodeGear).mockReset().mockImplementation(realEncode);
    vi.spyOn(db.value, 'getItemDescriptions').mockResolvedValue({});
    itemNameMap.value = { 1: '頭盔 1', 2: '長劍 2', 3: '短劍 3', 4: '遺物甲', 5: '圖騰甲' };
    useToast().items.length = 0;
});
afterEach(() => {
    useContextMenu().close(); w?.unmount(); w = null; document.body.innerHTML = '';
    ownerEquipment.value = []; ownerTotems.value = []; ownerStats.value = null; ownerProfile.value = null;
    ownerFarm.value = null; ownerCharacterName.value = ''; skillNameMap.value = {};
    vi.unstubAllGlobals(); vi.restoreAllMocks();
});
const q = (s: string) => document.querySelector<HTMLElement>(s)!;
const qa = (s: string) => Array.from(document.querySelectorAll<HTMLElement>(s));
const slot = (pocket: number) => q(`[data-pocket="${pocket}"]`);
const source = (id: string) => q(`[data-source="${id}"]`);
const select = async (id: string) => { source(id).click(); await nextTick(); };
const title = () => q('[data-detail-title]').textContent!.trim();
const detail = () => q('[data-detail]').textContent!;
const menu = () => qa('[role="menuitem"]').map(e => e.textContent!.trim());
const toasts = () => useToast().items.map(t => t.text);
const code = () => q('[data-gear-code] input') as HTMLInputElement;
const copyButton = () => q('[data-gear-copy]') as HTMLButtonElement;
const hasCode = () => vi.waitFor(() => expect(code().value).toMatch(/^mogugi-gear:1:./));
const weaponSet = async (i: 0 | 1) => { qa('[data-set-switch] [role="radio"]')[i].click(); await nextTick(); };
const ev = () => new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
const stubClipboard = (writeText: unknown) => vi.stubGlobal('navigator', { clipboard: { writeText } });

describe('EquipmentTab', () => {
    it('has the five blocks and none of the analysis views', () => {
        mountTab();
        expect(qa('[data-block-title]').map(e => e.textContent!.trim())).toEqual(
            ['基本資訊', '素質資訊', '素質來源', '明細', '素質來源總表']);
        for (const gone of ['分析', '音樂分析', '逐件貢獻']) expect(document.body.textContent).not.toContain(gone);
        expect(q('.toolbar [data-wip]').textContent).toBe('開發中');
    });

    describe('gear code', () => {
        it('is disabled until a character snapshot arrives', async () => {
            ownerEquipment.value = [worn(8, 1)];
            mountTab();
            expect(copyButton().disabled).toBe(true);
            expect(code().disabled).toBe(true);
            expect(code().placeholder).toBe('換頻後會出現');
            expect(encodeGear).not.toHaveBeenCalled();
            ownerProfile.value = profile();
            await hasCode();
            expect(code().readOnly).toBe(true);
            expect(copyButton().disabled).toBe(false);
        });
        it('encodes what the page shows, and copies the same string', async () => {
            const writeText = vi.fn().mockResolvedValue(undefined);
            stubClipboard(writeText);
            ownerProfile.value = profile();
            ownerEquipment.value = [worn(8, 1)];
            ownerTotems.value = [totem('t1', 5, 'ISBSTR:2:4;')];
            ownerCharacterName.value = '示範甲';
            ownerFarm.value = { recorded: true, count: 0, at: 0, items: [] };
            mountTab();
            await hasCode();
            expect(vi.mocked(encodeGear).mock.lastCall![0]).toMatchObject({
                name: '示範甲', equipment: ownerEquipment.value, totems: ownerTotems.value, farm: ownerFarm.value,
            });
            copyButton().click();
            await vi.waitFor(() => expect(toasts()).toEqual(['已複製']));
            expect(writeText).toHaveBeenCalledWith(code().value);
        });
        it('does not re-encode when only current life, mana or stamina changed', async () => {
            const stats = (over: Record<string, unknown> = {}) => panel({ life: 1, mana: 1, stamina: 1, str: 5, ...over });
            ownerProfile.value = profile();
            ownerStats.value = stats();
            mountTab();
            await hasCode();
            const calls = () => vi.mocked(encodeGear).mock.calls.length;
            const before = calls();
            for (const over of [{ life: 2 }, { mana: 2 }, { stamina: 2 }]) {
                ownerStats.value = stats(over); await nextTick();
            }
            expect(calls()).toBe(before);
            ownerStats.value = stats({ life: 3, str: 6 }); await nextTick();
            expect(calls()).toBe(before + 1);
            expect(vi.mocked(encodeGear).mock.lastCall![0].panel).toMatchObject({ life: 3, str: 6 });
            ownerStats.value = null; await nextTick();
            expect(calls()).toBe(before + 2);
        });
        it('says so when copying fails', async () => {
            stubClipboard(vi.fn().mockRejectedValue(new Error('no')));
            ownerProfile.value = profile();
            mountTab();
            await hasCode();
            copyButton().click();
            await vi.waitFor(() => expect(toasts()).toEqual(['複製失敗']));
        });
        it('keeps the newer code when an earlier encode finishes later', async () => {
            const done: ((s: string) => void)[] = [];
            vi.mocked(encodeGear).mockImplementation(() => new Promise(r => done.push(r)));
            ownerProfile.value = profile();
            mountTab();
            ownerEquipment.value = [worn(8, 1)]; await nextTick();
            ownerEquipment.value = [worn(8, 2)]; await nextTick();
            expect(done).toHaveLength(3);
            done[2]('mogugi-gear:1:new'); done[1]('mogugi-gear:1:old'); done[0]('mogugi-gear:1:first');
            await new Promise(r => setTimeout(r));
            expect(code().value).toBe('mogugi-gear:1:new');
        });
        it('is cleared and cannot be copied when encoding fails', async () => {
            vi.spyOn(console, 'warn').mockImplementation(() => {});
            ownerProfile.value = profile();
            mountTab();
            await hasCode();
            vi.mocked(encodeGear).mockRejectedValueOnce(new Error('no'));
            ownerEquipment.value = [worn(8, 1)];
            await vi.waitFor(() => expect(code().value).toBe(''));
            expect(copyButton().disabled).toBe(true);
        });
    });

    describe('auto-update off', () => {
        it('freezes equipment, totems, stats, profile, farm, name and the code until refresh', async () => {
            ownerProfile.value = profile({ skillRanks: {} });
            ownerStats.value = panel({ level: 100 });
            ownerEquipment.value = [worn(8, 1)];
            ownerCharacterName.value = '甲';
            mountTab();
            await hasCode();
            q('[role="switch"]').click(); await nextTick();
            expect(settingsStorage.getItem('equipmentAutoFetch')).toBe('false');
            await new Promise(r => setTimeout(r));
            const frozen = code().value;
            const calls = vi.mocked(encodeGear).mock.calls.length;

            ownerEquipment.value = [worn(8, 2)];
            ownerTotems.value = [totem('t1', 5, 'ISBSTR:2:4;')];
            ownerStats.value = panel({ level: 101 });
            ownerProfile.value = profile({ multiClass: arcana(3) });
            ownerFarm.value = { recorded: false, count: 0, at: 0, items: [] };
            ownerCharacterName.value = '乙';
            await new Promise(r => setTimeout(r));
            expect(slot(8).textContent).toContain('頭盔');
            expect(document.querySelector('[data-source="totem:t1"]')).toBeNull();
            expect(q('[data-character-info]').textContent).toContain('甲');
            expect(q('[data-character-info]').textContent).toContain('100/200');
            expect(source('farm').textContent).not.toContain('未記錄');
            expect(q('[data-character-info]').textContent).not.toContain('縛魂者');
            expect(vi.mocked(encodeGear).mock.calls.length).toBe(calls);
            expect(code().value).toBe(frozen);

            q('[data-refresh]').click(); await nextTick();
            expect(slot(8).textContent).toContain('長劍');
            expect(source('totem:t1').textContent).toContain('圖騰甲');
            expect(q('[data-character-info]').textContent).toContain('乙');
            expect(source('farm').textContent).toContain('未記錄');
            await vi.waitFor(() => expect(code().value).not.toBe(frozen));
        });
        it('starts frozen on an unread snapshot when stored off', () => {
            settingsStorage.setItem('equipmentAutoFetch', 'false');
            ownerEquipment.value = [worn(8, 1)];
            mountTab();
            expect(slot(8).textContent).toContain('—');
        });
    });

    describe('sources and detail', () => {
        it('shows the main hand by default and the clicked slot after', async () => {
            ownerEquipment.value = [worn(10, 2), worn(32, 4)];
            mountTab();
            expect(title()).toBe('長劍');
            expect(source('p:10').getAttribute('aria-pressed')).toBe('true');
            await select('p:32');
            expect(title()).toBe('遺物甲');
            expect(source('p:32').getAttribute('aria-pressed')).toBe('true');
            expect(source('p:10').getAttribute('aria-pressed')).toBe('false');
            expect(source('p:32').tagName).toBe('BUTTON');
            await select('p:8');
            expect(title()).toBe('頭部');
            expect(detail()).toContain('無');
        });
        it('tells unread slots from empty ones', async () => {
            mountTab();
            const texts = () => [slot(10), slot(8), slot(32), q('[data-detail]')].map(e => e.textContent!);
            for (const t of texts()) { expect(t).toContain('—'); expect(t).not.toContain('無'); }
            ownerProfile.value = profile(); await nextTick();
            for (const t of texts()) { expect(t).toContain('無'); expect(t).not.toContain('—'); }
            ownerProfile.value = null;
            ownerEquipment.value = [worn(5, 1)]; await nextTick();
            for (const t of texts()) expect(t).toContain('無');
        });
        it('puts accessories either side of the head on the top row', () => {
            mountTab();
            expect(qa('.main [data-pocket]').slice(0, 3).map(e => e.dataset.pocket)).toEqual(['16', '8', '17']);
        });
        it('switches both hands with one I/II control, not remembered', async () => {
            ownerEquipment.value = [worn(10, 2), worn(11, 3), worn(13, 1), worn(14, 4)];
            mountTab();
            await select('p:14');
            await weaponSet(1);
            expect(document.querySelector('[data-pocket="10"]')).toBeNull();
            expect(slot(11).textContent).toContain('短劍');
            expect(slot(13).textContent).toContain('頭盔');
            expect(title()).toBe('短劍');
            await weaponSet(0);
            expect(title()).toBe('長劍');
            await weaponSet(1);
            w!.unmount(); document.body.innerHTML = '';
            mountTab();
            expect(document.querySelector('[data-pocket="10"]')).not.toBeNull();
        });
        it('farm: not recorded, with how to record it', async () => {
            ownerFarm.value = { recorded: false, count: 0, at: 0, items: [] };
            mountTab();
            await select('farm');
            for (const text of ['未記錄', '進一次自己的農場就會記錄']) {
                expect(source('farm').textContent).toContain(text);
                expect(detail()).toContain(text);
            }
        });
        it('farm: unread is a dash; recorded lists facility and enhancement text', async () => {
            mountTab();
            await select('farm');
            expect(source('farm').textContent).toContain('—');
            ownerFarm.value = { recorded: true, count: 1, at: 0, items: [{ facilityId: 1217, metadata: 'EST:1:5;' }] };
            await nextTick();
            expect(detail()).toContain('1217');
            expect(detail()).toContain('EST:1:5;');
        });
        it('ogham: five slots, unread is a dash and empty is 無', async () => {
            ownerProfile.value = profile();
            mountTab();
            const slots = () => [1, 2, 3, 4, 5].map(n => source(`ogham:${n}`).textContent!);
            for (const t of slots()) { expect(t).toContain('—'); expect(t).not.toContain('無'); }
            ownerProfile.value = profile({ ogham: [{ kind: 1, level: 3, options: [10, 23], slot: 2 }] });
            await nextTick();
            expect(slots()[1]).toContain('貝斯');
            expect(slots()[1]).toContain('等級 3');
            expect(slots()[0]).toContain('無');
            await select('ogham:2');
            expect(title()).toBe('貝斯');
            expect(detail()).toContain('等級 3');
            expect(detail()).toContain('2 個選項');
        });
        it('skills: ranks of the current arcana only', async () => {
            skillNameMap.value = { 59120: '示範射擊', 59040: '別的秘法技' };
            ownerProfile.value = profile({ multiClass: arcana(7) });
            mountTab();
            await select('skill');
            expect(source('skill').textContent).not.toContain('—');
            expect(source('skill').textContent).toContain('已含在基礎素質');
            expect(detail()).toContain('已含在基礎素質');
            expect(detail()).not.toContain('—');
            ownerProfile.value = profile({ multiClass: arcana(7), skillRanks: { 59120: 18, 59121: 0, 59040: 5 } });
            await nextTick();
            const rows = qa('[data-detail] [data-skill]')
                .map(e => Array.from(e.children, c => c.textContent));
            expect(rows).toEqual([['示範射擊', '3 段'], ['#59121', '練習']]);
            expect(source('skill').textContent).toContain('2 招，已含在基礎素質');
            expect(detail()).toContain('已含在基礎素質');
            ownerProfile.value = profile({ multiClass: arcana(7), skillRanks: {} });
            await nextTick();
            expect(source('skill').textContent).toContain('無');
        });
        it('marks arcana level bonuses as part of the base, talent bonuses not', async () => {
            mountTab();
            await select('arcana');
            expect(source('arcana').textContent).toContain('已含在基礎素質');
            expect(source('arcana').textContent).not.toContain('—');
            expect(q('[data-detail-note]').textContent).toBe('已含在基礎素質');
            expect(detail()).not.toContain('—');
            await select('talent');
            expect(source('talent').textContent).toContain('—');
            expect(source('talent').textContent).not.toContain('基礎素質');
            expect(detail()).toContain('—');
            expect(detail()).not.toContain('基礎素質');
        });
        it('Eweca bonus: a dash until the character is read, then the five values from the packet', async () => {
            mountTab();
            await select('eweca');
            expect(source('eweca').textContent).toContain('艾維卡加成');
            expect(source('eweca').textContent).toContain('—');
            expect(detail()).toContain('—');
            expect(detail()).not.toContain('由封包帶入');
            const six = (eweca: number) => [0, 0, 0, 0, eweca, 0];
            ownerStats.value = panel({ parts: {
                str: six(447), int: six(0), dex: six(3), will: six(4), luck: six(5),
                attackMin: [0], attackMax: [0], balance: [0],
                base: { life: 0, mana: 0, stamina: 0, defense: 0, protection: 0 },
            } });
            await nextTick();
            expect(source('eweca').textContent).toContain('由封包帶入');
            expect(source('eweca').textContent).not.toContain('—');
            expect(q('[data-detail-note]').textContent).toBe('由封包帶入');
            for (const text of ['力量 447', '敏捷 3', '意志 4', '幸運 5']) expect(detail()).toContain(text);
            expect(detail()).not.toContain('智力');
        });
        it('totems: a counted list; a deactivated one gives up the detail to the main hand', async () => {
            ownerEquipment.value = [worn(10, 2)];
            ownerTotems.value = [totem('t1', 5, 'ISBSTR:2:4;'), totem('t2', 1, '')];
            ownerProfile.value = profile();
            mountTab();
            expect(q('[data-totems]').textContent).toContain('圖騰（1）');
            await select('totem:t1');
            expect(title()).toBe('圖騰甲');
            expect(detail()).toContain('力量 4');
            ownerTotems.value = []; await nextTick();
            expect(title()).toBe('長劍');
            expect(q('[data-totems]').textContent).toContain('圖騰（0）');
            expect(q('[data-totems]').textContent).toContain('無');
        });
        it('totems are a dash before the snapshot', () => {
            mountTab();
            expect(q('[data-totems]').textContent).toContain('—');
            expect(q('[data-totems]').textContent).not.toContain('無');
        });
        it('totems an old recording did not carry are a dash, and left out of the code', async () => {
            ownerProfile.value = profile();
            ownerTotems.value = null;
            mountTab();
            expect(q('[data-totems]').textContent).toContain('—');
            expect(q('[data-totems]').textContent).not.toContain('無');
            expect(q('[data-totems]').textContent).not.toContain('（0）');
            await hasCode();
        });
        it('renders item names as text, never as HTML', () => {
            itemNameMap.value = { 1: '<b data-evil>甲</b>' };
            ownerEquipment.value = [worn(10, 1)];
            mountTab();
            expect(document.querySelector('[data-evil]')).toBeNull();
            expect(title()).toBe('<b data-evil>甲</b>');
        });
    });

    describe('stats', () => {
        const value = (key: string) => q(`[data-stat="${key}"] [data-value]`).textContent!.trim();
        const big = () => qa('[data-big] [data-stat]').map(e => e.dataset.stat);
        const parts = {
            str: [100.04], int: [0], dex: [0], will: [0], luck: [0], balance: [50], attackMin: [0], attackMax: [0],
            base: { life: 0, mana: 0, stamina: 0, defense: 0, protection: 0 },
        };
        it('adds base and sources, rounds to one decimal, marks percents and dashes unknowns', () => {
            ownerStats.value = panel({ parts });
            ownerTotems.value = [totem('t1', 5, 'ISBSTR:2:4;')];
            mountTab();
            expect(value('str')).toBe('104');
            expect(value('balance')).toBe('50%');
            expect(value('critDamage')).toBe('—');
            expect(document.body.textContent).toContain('由基礎素質與讀得到的來源相加，部分來源未計入，遊戲改版後可能失真');
        });
        it('shows the attack stats of the current arcana large', async () => {
            mountTab();
            expect(big()).toEqual(['attackMax', 'attackMin']);
            ownerProfile.value = profile({ multiClass: arcana(3) }); await nextTick();
            expect(big()).toEqual(['magicAttack']);
            ownerProfile.value = profile({ multiClass: arcana(8) }); await nextTick();
            expect(big()).toEqual(['alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth']);
        });
        it('says the caps are unknown only when the character was read without them', async () => {
            const note = () => q('[data-stat-note]').textContent!.trim();
            const plain = '由基礎素質與讀得到的來源相加，部分來源未計入，遊戲改版後可能失真';
            mountTab();
            expect(note()).toBe(plain);
            ownerStats.value = panel({ parts }); await nextTick();
            expect(note()).toBe(`${plain}；上限未知`);
            ownerStats.value = panel({ parts, limits: { str: 0, int: 0, dex: 0, will: 0, luck: 0, balance: 0 } });
            await nextTick();
            expect(note()).toBe(plain);
        });
        it('copies "label value" from the context menu', async () => {
            const writeText = vi.fn().mockResolvedValue(undefined);
            stubClipboard(writeText);
            ownerStats.value = panel({ parts });
            mountTab();
            q('[data-stat="str"]').dispatchEvent(ev()); await nextTick();
            expect(menu()).toEqual(['複製數值']);
            qa('[role="menuitem"]')[0].click(); await nextTick();
            expect(writeText).toHaveBeenCalledWith('力量 100');
        });
    });

    describe('source table', () => {
        const groupRows = () => qa('[data-table] [data-group-row]');
        const itemRows = () => qa('[data-table] [data-item-row]');
        const names = () => itemRows().map(r => r.querySelector('th')!.textContent!);
        const expandAll = async () => { q('[data-expand-all]').click(); await nextTick(); };

        it('starts with the twelve groups; expanding all lists every slot', async () => {
            ownerEquipment.value = [worn(10, 2)];
            mountTab();
            expect(groupRows()).toHaveLength(12);
            expect(itemRows()).toHaveLength(0);
            expect(qa('[data-table] thead th')).toHaveLength(24);
            await expandAll();
            expect(itemRows().length).toBeGreaterThan(20);
            expect(names().join()).toContain('長劍');
            expect(q('[data-expand-all]').textContent).toContain('全部收合');
            await expandAll();
            expect(itemRows()).toHaveLength(0);
        });
        it('expands one group with its own button', async () => {
            mountTab();
            const button = groupRows()[0].querySelector('button')!;
            expect(button.getAttribute('aria-expanded')).toBe('false');
            button.click(); await nextTick();
            expect(button.getAttribute('aria-expanded')).toBe('true');
            expect(itemRows()).toHaveLength(2);
        });
        it('lists set II weapons after the switch', async () => {
            ownerEquipment.value = [worn(10, 2), worn(11, 3), worn(13, 1), worn(14, 4)];
            mountTab();
            await expandAll();
            await weaponSet(1);
            expect(names().slice(0, 2).join()).toContain('短劍');
            expect(names().slice(0, 2).join()).toContain('頭盔');
            expect(names().join()).not.toContain('長劍');
        });
        it('labels the groups already in the base and keeps their cells empty', () => {
            mountTab();
            const labels = groupRows().map(r => r.querySelector('th')!.textContent!.trim());
            expect(labels.slice(-4)).toEqual(
                ['技能加成（已含在基礎素質）', '才能等級加成', '秘法等級加成（已含在基礎素質）', '艾維卡加成（由封包帶入）']);
            for (const r of groupRows().slice(-4)) {
                expect(new Set(Array.from(r.querySelectorAll('td'), c => c.textContent))).toEqual(new Set(['—']));
            }
        });
        it('offers the item name only on rows that are items', async () => {
            ownerEquipment.value = [worn(10, 2)];
            ownerProfile.value = profile({ ogham: [{ kind: 1, level: 3, options: [], slot: 1 }] });
            mountTab();
            await expandAll();
            const row = (text: string) => itemRows().find(r => r.textContent!.includes(text))!;
            row('貝斯').dispatchEvent(ev()); await nextTick();
            expect(menu()).toEqual([]);
            row('長劍').dispatchEvent(ev()); await nextTick();
            expect(menu()).toEqual(['複製物品名']);
        });
        it('puts the unsorted remainder above the stat row without adding it', async () => {
            const zero = { life: 0, mana: 0, stamina: 0, defense: 0, protection: 0 };
            ownerStats.value = panel({
                parts: {
                    str: [100, 0, -7, 0, 0, 0], int: [0], dex: [0], will: [0], luck: [0],
                    attackMin: [0], attackMax: [0], balance: [0], base: zero, defense: [0, 0, 7],
                },
            });
            ownerEquipment.value = [worn(8, 1)];
            mountTab();
            const column = (label: string) => qa('[data-table] thead th').findIndex(c => c.textContent === label) - 1;
            const cell = (row: Element, label: string) => row.querySelectorAll('td')[column(label)].textContent!.trim();
            const row = q('[data-unsorted-row]');
            expect(row.querySelector('th')!.textContent!.trim()).toBe('未歸類');
            expect(row.querySelector('button')).toBeNull();
            expect(cell(row, '力量')).toBe('-7');
            expect(cell(row, '防禦')).toBe('0');
            expect(cell(row, '暴擊傷害')).toBe('—');
            const rows = qa('[data-table] tr');
            expect(rows.indexOf(row)).toBe(rows.length - 2);
            const total = q('[data-table] tfoot tr');
            expect(cell(total, '力量')).toBe('100');
            expect(cell(total, '防禦')).toBe('7');
            await expandAll();
            expect(qa('[data-table] tr').indexOf(q('[data-unsorted-row]'))).toBe(qa('[data-table] tr').length - 2);
            expect(document.body.textContent).toContain(
                '細工、遺物、才能等尚未計入。未歸類＝遊戲合計減去讀得到的來源，只供對照；遊戲合計以目前拿著的武器為準。');
        });
        it('shows a dash for no data and ends with the stat row', () => {
            ownerEquipment.value = [worn(8, 1)];
            mountTab();
            const cells = (row: Element) => Array.from(row.querySelectorAll('td')).map(c => c.textContent!.trim());
            const defense = qa('[data-table] thead th').findIndex(c => c.textContent === '防禦') - 1;
            expect(cells(groupRows()[1])[defense]).toBe('7');
            expect(cells(groupRows()[0])[defense]).toBe('—');
            expect(cells(q('[data-table] tfoot tr'))[defense]).toBe('7');
            expect(document.body.textContent).toContain('細工、遺物、才能等尚未計入');
        });
    });

    it('slot context menu copies name, id and tooltip text; weapon cell also toggles I/II', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        stubClipboard(writeText);
        ownerEquipment.value = [worn(8, 1), worn(10, 2)];
        mountTab();
        slot(8).dispatchEvent(ev()); await nextTick();
        expect(menu()).toEqual(['複製物品名', '複製物品 ID', '複製提示文字']);
        qa('[role="menuitem"]')[1].click(); await nextTick();
        expect(writeText).toHaveBeenCalledWith('1');
        slot(10).dispatchEvent(ev()); await nextTick();
        expect(menu()).toEqual(['複製物品名', '複製物品 ID', '複製提示文字', '切換 I／II']);
        qa('[role="menuitem"]')[3].click(); await nextTick();
        expect(document.querySelector('[data-pocket="11"]')).not.toBeNull();
    });
});
