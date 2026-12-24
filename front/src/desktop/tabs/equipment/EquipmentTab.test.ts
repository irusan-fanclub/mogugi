// @vitest-environment happy-dom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { defineComponent, h, KeepAlive, nextTick, ref } from 'vue';
import { flushPromises, mount, VueWrapper } from '@vue/test-utils';
import EquipmentTab from './EquipmentTab.vue';
import DContextMenu from '../../ui/DContextMenu.vue';
import { useContextMenu } from '../../ui/useContextMenu';
import { useToast } from '../../ui/useToast';
import {
    db, itemNameMap, ownerCharacterName, ownerConditions, ownerEquipment, ownerExtraSets, ownerFarm, ownerMagicCircles, ownerProfile, ownerStats, ownerTotems, skillNameMap,
} from '@/store';
import { encodeGear } from '@/lib/gearCode';
import { gearModel } from '@/lib/gearModel';
import { resetSettingsForTest, saveSetting, settingsStorage } from '@/lib/settingsStorage';
import { TABLES } from '@/vendor/gear/data.js';
import fixtureTables from '@/vendor/gear/fixture/tables.json?raw';

// The tab's database is a computed of the store, so the tables come from a source the test sets.
const gear = vi.hoisted(() => ({ source: null as unknown }));
vi.mock('@/lib/gearModel', async importOriginal => {
    const real = await importOriginal<typeof import('@/lib/gearModel')>();
    return { ...real, gearModel: vi.fn(real.gearModel), loadGearTables: () => real.loadGearTables(gear.source as never) };
});
vi.mock('@/lib/gearCode', async importOriginal => {
    const real = await importOriginal<typeof import('@/lib/gearCode')>();
    return { ...real, encodeGear: vi.fn(real.encodeGear) };
});
const openExternal = vi.hoisted(() => vi.fn());
vi.mock('@/lib/openExternal', () => ({ openExternal }));
const realEncode = (await vi.importActual<typeof import('@/lib/gearCode')>('@/lib/gearCode')).encodeGear;

const worn = (pocket: number, id: number, over: Record<string, unknown> = {}) =>
    ({ pocket, eid: `e${pocket}`, item: { id, defense: 7, protection: 3, ...over } }) as never;
const totem = (eid: string, id: number, metadata: string) => ({ pocket: 2, eid, item: { id, metadata } }) as never;
const panel = (over: Record<string, unknown> = {}) => ({ level: 200, cumulatedLevel: 100, charType: 8002, ...over }) as never;
const profile = (over: Record<string, unknown> = {}) => ({ titles: null, talent: null, multiClass: null, ...over }) as never;
const arcana = (currentClassId: number) => ({ currentClassId, classes: [{ classId: currentClassId, exp: 0, arcanaLevel: 1 }] });

type Tables = Record<string, Record<string, unknown>[]>;
const BASE: Tables = JSON.parse(fixtureTables);
/** A fresh table source per use (a complete load is cached per object). Tables without a fixture get a dummy row. */
function useDb(over: Tables = {}, missing: string[] = []) {
    const getGearTable = vi.fn(async (name: string) => {
        if (missing.includes(name)) throw new Error(`no such table: gd_${name}`);
        return over[name] ?? BASE[name] ?? [{ unused: 1 }];
    });
    gear.source = { getGearTable, getGameVersion: async () => '175' };
    return getGearTable;
}

let w: VueWrapper | null = null;
/** Without flushing, the tables are still loading. */
function mountNow() {
    w = mount(defineComponent({ setup: () => () => [h(EquipmentTab), h(DContextMenu)] }), { attachTo: document.body });
}
async function mountTab() {
    mountNow();
    await flushPromises();
}
beforeEach(() => {
    resetSettingsForTest();
    vi.mocked(encodeGear).mockReset().mockImplementation(realEncode);
    vi.spyOn(db.value, 'getItemDescriptions').mockResolvedValue({});
    useDb();
    itemNameMap.value = { 1: '頭盔 1', 2: '長劍 2', 3: '短劍 3', 4: '遺物甲', 5: '圖騰甲' };
    useToast().items.length = 0;
});
afterEach(() => {
    useContextMenu().close(); w?.unmount(); w = null; document.body.innerHTML = '';
    ownerExtraSets.value = null; ownerMagicCircles.value = null; ownerEquipment.value = []; ownerTotems.value = []; ownerStats.value = null; ownerProfile.value = null;
    ownerFarm.value = null; ownerCharacterName.value = ''; skillNameMap.value = {}; ownerConditions.value = null;
    vi.unstubAllGlobals(); vi.restoreAllMocks();
});
const q = (s: string) => document.querySelector<HTMLElement>(s)!;
const qa = (s: string) => Array.from(document.querySelectorAll<HTMLElement>(s));
const slot = (pocket: number) => q(`[data-pocket="${pocket}"]`);
const source = (id: string) => q(`[data-source="${id}"]`);
const select = async (id: string) => { source(id).click(); await nextTick(); };
const openLists = (...ids: string[]) => saveSetting('equipmentOpenLists', ids);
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
    it('has the five blocks and none of the analysis views', async () => {
        await mountTab();
        expect(qa('[data-block-title]').map(e => e.textContent!.trim())).toEqual(
            ['基本資訊', '素質資訊', '素質來源', '明細', '素質來源總表']);
        for (const gone of ['分析', '音樂分析', '逐件貢獻']) expect(document.body.textContent).not.toContain(gone);
        expect(q('.toolbar [data-wip]').textContent).toBe('開發中');
    });

    it('lists the stardust in its detail, with the switches', async () => {
        const stardust = { grade: 15, levels: Array(15).fill(10), shapes: [28] };
        ownerProfile.value = profile({ stardust });
        ownerEquipment.value = [worn(54, 3620000, { metadata: 'IMOWCTS:s:1;' })];
        await mountTab();
        slot(54).click(); await nextTick();
        expect(q('[data-stardust]').textContent).toContain('×1.2');
        expect(q('[data-stardust]').textContent).toContain('+10%');
        const effects = qa('[data-stardust-effect]').map(e => e.textContent!);
        expect(effects).toHaveLength(15);
        expect([0, 1, 2, 4].map(i => /Lv\.10(・未啟用|・啟用)?/.exec(effects[i])?.[0]))
            .toEqual(['Lv.10・未啟用', 'Lv.10・啟用', 'Lv.10', 'Lv.10・啟用']);
        expect(q('[data-stardust-unread]')).toBeNull();
        ownerEquipment.value = [worn(54, 3620000, { metadata: 'IMOWCTS:s:x;' })]; await nextTick();
        expect(q('[data-stardust-unread]').textContent).toContain('未讀到');
        expect(q('[data-stardust]').textContent).not.toContain('・');
        ownerProfile.value = profile({ stardust: null }); await nextTick();
        expect(q('[data-stardust]')).toBeNull();
    });

    describe('gear code', () => {
        it('is disabled until a character snapshot arrives', async () => {
            ownerEquipment.value = [worn(8, 1)];
            await mountTab();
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
            await mountTab();
            await hasCode();
            expect(vi.mocked(encodeGear).mock.lastCall![0]).toMatchObject({
                name: '示範甲', equipment: ownerEquipment.value, totems: ownerTotems.value, farm: ownerFarm.value,
            });
            copyButton().click();
            await vi.waitFor(() => expect(toasts()).toEqual(['已複製']));
            expect(writeText).toHaveBeenCalledWith(code().value);
        });
        it('opens the web page with the whole code behind the #', async () => {
            openExternal.mockClear();
            await mountTab();
            const button = q('[data-gear-open]') as HTMLButtonElement;
            expect(button.disabled).toBe(true);
            ownerProfile.value = profile();
            await hasCode();
            expect(button.disabled).toBe(false);
            button.click();
            expect(openExternal.mock.calls).toEqual([[`https://mabinogi.moguforge.com/gear/#${code().value}`]]);
        });
        it('does not re-encode when only current life, mana or stamina changed', async () => {
            const stats = (over: Record<string, unknown> = {}) => panel({ life: 1, mana: 1, stamina: 1, str: 5, ...over });
            ownerProfile.value = profile();
            ownerStats.value = stats();
            await mountTab();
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
        describe('extra sets', () => {
            const set = (index: number, ...cells: [number, number][]) => ({
                index, items: cells.map(([slot, id]) => ({ slot, eid: `x${index}${slot}`, item: { id } as never })),
            });
            const extra = (active: number | null) => ({ active, sets: [{ ...set(0, [5, 2]), name: '雙刀' }, set(1, [0, 1]), set(2), set(3, [0, 1], [5, 3])] });
            const note = () => q('[data-extra-note]')?.textContent;
            const labels = () => qa('[data-extra-sets] [role="checkbox"]').map(e => e.textContent!.trim());
            const skipped = () => vi.mocked(encodeGear).mock.lastCall![0].skippedSets;
            const click = async (s: string) => { q(s).click(); await nextTick(); };

            it('puts all of them in, and says so', async () => {
                ownerProfile.value = profile();
                await mountTab();
                await hasCode();
                expect(note()).toBeUndefined();
                ownerExtraSets.value = extra(-1); await nextTick();
                expect(note()).toBe('包含額外裝備欄 3 組');
                expect(vi.mocked(encodeGear).mock.lastCall![0]).toMatchObject({ extraSets: extra(-1), skippedSets: [] });
                expect(q('[data-gear-long]')).toBeNull();
            });
            it('lets the player leave sets out, but not the one in use', async () => {
                ownerProfile.value = profile();
                ownerExtraSets.value = extra(2);
                await mountTab();
                await hasCode();
                expect(note()).toBe('包含額外裝備欄 4 組');
                await click('[data-extra-pick]');
                expect(labels()).toEqual(['全部', '3號（使用中，一定會放）', '雙刀', '2號', '4號']);
                expect(q('[data-extra-hint]').textContent).toContain('改過勾選的話，要關掉遊戲再登入，或先登入別的角色再換回來');
                await click('[data-extra-set="3"]');
                expect(skipped()).toEqual([3]);
                expect(note()).toBe('包含額外裝備欄 3 組（共 4 組）');
                await click('[data-extra-sets] [role="checkbox"]');
                expect(skipped()).toEqual([]);
                await click('[data-extra-sets] [role="checkbox"]');
                expect(skipped()).toEqual([0, 1, 3]);
                expect(note()).toBe('包含額外裝備欄 1 組（共 4 組）');
                expect((q('[data-extra-in-use]') as HTMLButtonElement).disabled).toBe(true);
                ownerExtraSets.value = extra(-1); await nextTick();
                expect(note()).toBe('不包含額外裝備欄');
                ownerCharacterName.value = '別人'; await nextTick(); await nextTick();
                expect(skipped()).toEqual([]);
            });
            it('says when the ticks were not read, and else since when they are known', async () => {
                ownerProfile.value = profile();
                ownerExtraSets.value = extra(-1);
                await mountTab();
                await hasCode();
                expect(q('[data-extra-unread]').textContent).toContain('請開著 mogugi，關掉遊戲再登入');
                await click('[data-extra-pick]');
                expect(q('[data-extra-hint]').textContent).not.toContain('讀取時間');
                const settingsAt = new Date(2026, 0, 2, 3, 4, 5).getTime() / 1000;
                ownerExtraSets.value = { active: -1, settingsAt, sets: extra(-1).sets.map((s, i) => i ? s : { ...s, swap: 0 }) };
                await nextTick();
                expect(q('[data-extra-unread]')).toBeNull();
                expect(q('[data-extra-hint]').textContent).toContain('勾選讀取時間 2026-01-02 03:04。');
                ownerExtraSets.value = null; await nextTick();
                expect(q('[data-extra-unread]')).toBeNull();
            });
            it('counts a set that only changes titles or echo stones', async () => {
                ownerProfile.value = profile();
                ownerExtraSets.value = { active: -1, sets: [
                    { ...set(0), titles: { titleId: 0, optionTitleId: 5 } }, { ...set(1), echoStones: set(1, [2, 9]).items },
                    { ...set(2), swap: 511, echoSwap: 7, titles: {}, echoStones: [] },
                ] };
                await mountTab();
                await hasCode();
                expect(note()).toBe('包含額外裝備欄 2 組');
                await click('[data-extra-pick]');
                expect(labels()).toEqual(['全部', '1號', '2號']);
            });
            it('warns when the code is too long for a link', async () => {
                vi.mocked(encodeGear).mockResolvedValue(`mogugi-gear:1:${'a'.repeat(30_000)}`);
                ownerProfile.value = profile();
                ownerExtraSets.value = extra(-1);
                await mountTab();
                await hasCode();
                expect(q('[data-gear-long]').textContent).toContain('可以少放幾組');
                expect(copyButton().disabled).toBe(false);
            });
        });
        it('says so when copying fails', async () => {
            stubClipboard(vi.fn().mockRejectedValue(new Error('no')));
            ownerProfile.value = profile();
            await mountTab();
            await hasCode();
            copyButton().click();
            await vi.waitFor(() => expect(toasts()).toEqual(['複製失敗']));
        });
        it('keeps the newer code when an earlier encode finishes later', async () => {
            const done: ((s: string) => void)[] = [];
            vi.mocked(encodeGear).mockImplementation(() => new Promise(r => done.push(r)));
            ownerProfile.value = profile();
            await mountTab();
            ownerEquipment.value = [worn(8, 1)]; await nextTick();
            ownerEquipment.value = [worn(8, 2)]; await nextTick();
            expect(done).toHaveLength(3);
            done[2]('mogugi-gear:1:new'); done[1]('mogugi-gear:1:old'); done[0]('mogugi-gear:1:first');
            await new Promise(r => setTimeout(r));
            expect(code().value).toBe('mogugi-gear:1:new');
        });
        it('follows the conditions in the model and the code together, and nothing else', async () => {
            ownerProfile.value = profile();
            ownerEquipment.value = [worn(32, 4)];
            await mountTab();
            await hasCode();
            const descriptions = vi.mocked(db.value.getItemDescriptions).mock.calls.length;
            const conditions = [{ id: 7, params: '' }];
            ownerConditions.value = conditions;
            await nextTick();
            expect(vi.mocked(gearModel).mock.lastCall![0].conditions).toEqual(conditions);
            await vi.waitFor(() => expect(vi.mocked(encodeGear).mock.lastCall![0].conditions).toEqual(conditions));
            expect(vi.mocked(db.value.getItemDescriptions).mock.calls.length).toBe(descriptions);
        });
        it('is cleared and cannot be copied when encoding fails', async () => {
            vi.spyOn(console, 'warn').mockImplementation(() => {});
            ownerProfile.value = profile();
            await mountTab();
            await hasCode();
            vi.mocked(encodeGear).mockRejectedValueOnce(new Error('no'));
            ownerEquipment.value = [worn(8, 1)];
            await vi.waitFor(() => expect(code().value).toBe(''));
            expect(copyButton().disabled).toBe(true);
        });
    });

    describe('auto-update off', () => {
        it('freezes equipment, totems, stats, profile, farm, name and the code until refresh', async () => {
            openLists('totem');
            ownerProfile.value = profile({ skillRanks: {} });
            ownerStats.value = panel({ level: 100 });
            ownerEquipment.value = [worn(8, 1)];
            ownerCharacterName.value = '甲';
            ownerConditions.value = [{ id: 1, params: '' }];
            await mountTab();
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
            ownerConditions.value = [{ id: 2, params: '' }];
            await new Promise(r => setTimeout(r));
            expect(slot(8).textContent).toContain('頭盔');
            expect(source('totem').textContent).not.toContain('力量 4');
            expect(q('[data-character-info]').textContent).toContain('甲');
            expect(q('[data-character-info]').textContent).toContain('100/200');
            expect(source('farm').textContent).not.toContain('未記錄');
            expect(q('[data-character-info]').textContent).not.toContain('縛魂者');
            expect(vi.mocked(encodeGear).mock.calls.length).toBe(calls);
            expect(code().value).toBe(frozen);
            await weaponSet(1);
            expect(vi.mocked(gearModel).mock.lastCall![0].conditions).toEqual([{ id: 1, params: '' }]);
            await weaponSet(0);

            q('[data-refresh]').click(); await nextTick();
            expect(vi.mocked(gearModel).mock.lastCall![0].conditions).toEqual([{ id: 2, params: '' }]);
            expect(slot(8).textContent).toContain('長劍');
            expect(source('totem').textContent).toContain('力量 4');
            expect(q('[data-character-info]').textContent).toContain('乙');
            expect(source('farm').textContent).toContain('未記錄');
            await vi.waitFor(() => expect(code().value).not.toBe(frozen));
        });
        it('starts frozen on an unread snapshot when stored off', async () => {
            settingsStorage.setItem('equipmentAutoFetch', 'false');
            ownerEquipment.value = [worn(8, 1)];
            await mountTab();
            expect(slot(8).textContent).toContain('—');
        });
    });

    describe('sources and detail', () => {
        it('shows the main hand by default and the clicked slot after', async () => {
            ownerEquipment.value = [worn(10, 2), worn(32, 4)];
            await mountTab();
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
            await mountTab();
            const texts = () => [slot(10), slot(8), slot(32), q('[data-detail]')].map(e => e.textContent!);
            for (const t of texts()) { expect(t).toContain('—'); expect(t).not.toContain('無'); }
            ownerProfile.value = profile(); await nextTick();
            for (const t of texts()) { expect(t).toContain('無'); expect(t).not.toContain('—'); }
            ownerProfile.value = null;
            ownerEquipment.value = [worn(5, 1)]; await nextTick();
            for (const t of texts()) expect(t).toContain('無');
        });
        it('puts accessories either side of the head on the top row', async () => {
            await mountTab();
            expect(qa('.main [data-pocket]').slice(0, 3).map(e => e.dataset.pocket)).toEqual(['16', '8', '17']);
        });
        it('switches both hands with one I/II control, not remembered', async () => {
            ownerEquipment.value = [worn(10, 2), worn(11, 3), worn(13, 1), worn(14, 4)];
            await mountTab();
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
            await mountTab();
            expect(document.querySelector('[data-pocket="10"]')).not.toBeNull();
        });
        it('magic circles: not read, then the chosen set before the others', async () => {
            const ability = (id: number, skill: number, name: string) => ({
                ability_id: id, skill_id: skill, ability_code: `addskillvar(${skill}, var1, *4);`, description: `${name}增加 [*4]% (*1等級)`,
            });
            useDb({ magic_circle_ability: [ability(1, 21007, '毒雲'), ability(274, 54102, '第一幕')] });
            ownerProfile.value = profile({ multiClass: arcana(9) });
            await mountTab();
            const totals = () => qa('.group [data-value]').map(e => e.textContent);
            const before = totals();
            await select('circles');
            expect(source('circles').textContent).toContain('沒有資料');
            expect(detail()).toContain('沒有魔法陣資料。請開著 mogugi，關掉遊戲再登入，或先登入別的角色再換回來');
            const at = new Date(2026, 0, 2, 3, 4, 5).getTime() / 1000;
            const cell = (id: number, level = 10) => ({ ability: id, level });
            ownerMagicCircles.value = {
                at, sets: [[cell(1), null, null], [cell(274), cell(0, 0), cell(999)], [null, null, null], [null, null, null]],
            } as never;
            await nextTick();
            expect(title()).toBe('魔法陣');
            expect(source('circles').textContent).toContain('第 2 組，3 個效果');
            expect(qa('[data-circle-set]').map(e => [e.querySelector('h4')!.textContent, ...[...e.querySelectorAll('[data-circle]')].map(c => c.textContent)]))
                .toEqual([
                    ['第 2 組', '第一幕增加40%等級10', '讀不到這個魔法陣', '讀不到這個魔法陣（#999）'],
                    ['第 1 組', '毒雲增加40%等級10'],
                ]);
            expect(detail()).toContain('組合讀取時間 2026-01-02 03:04。在遊戲改過的話，要關掉遊戲再登入，或先登入別的角色再換回來');
            expect(totals()).toEqual(before);
        });
        it('magic circles: says why no set is chosen', async () => {
            useDb({ magic_circle_ability: [{ ability_id: 1, skill_id: 21007, ability_code: '', description: '毒雲' }] });
            const none = [null, null, null];
            const sets = (ability: number) => ({ at: 1, sets: [[{ ability, level: 1 }, null, null], none, none, none] }) as never;
            ownerProfile.value = profile({ multiClass: arcana(9) });
            ownerMagicCircles.value = sets(1);
            await mountTab();
            const text = () => source('circles').textContent;
            expect(text()).toContain('沒有和目前秘法相關的組合');
            ownerMagicCircles.value = sets(5); await nextTick();
            expect(text()).toContain('有讀不到的魔法陣，無法自動選組');
            ownerProfile.value = profile(); await nextTick();
            expect(text()).toContain('目前的秘法無法自動選組');
            ownerMagicCircles.value = { at: 1, sets: [none, none, none, none] } as never; await nextTick();
            expect(text()).toContain('無');
            await select('circles');
            expect(qa('[data-circle-set]')).toHaveLength(0);
        });
        it('farm: not recorded, with how to record it', async () => {
            ownerFarm.value = { recorded: false, count: 0, at: 0, items: [] };
            await mountTab();
            await select('farm');
            for (const text of ['未記錄', '進一次自己的農場就會記錄']) {
                expect(source('farm').textContent).toContain(text);
                expect(detail()).toContain(text);
            }
        });
        it('farm: unread is a dash; recorded lists each model with its stats', async () => {
            openLists('farm');
            useDb({ farm_facility: [{ facility_id: 1217, kit_item_id: 54131, additional_bonus_id: 1 }] });
            await mountTab();
            await select('farm');
            expect(source('farm').textContent).toContain('—');
            ownerProfile.value = profile();
            ownerFarm.value = { recorded: true, count: 1, at: 0, items: [{ facilityId: 1217, metadata: 'EST:1:5;' }] };
            await nextTick();
            for (const text of ['已記錄 1 件', '魯艾利模型', '力量7', '意志6']) expect(detail()).toContain(text);
            for (const text of ['農場物品', '已記錄 1 件', '力量 7、意志 6']) expect(source('farm').textContent).toContain(text);
            expect(detail()).not.toContain('1217');
        });
        it('ogham: five slots, unread is a dash and empty is 無', async () => {
            useDb({ ogham_script: [{ ogham_script_id: 1, short_name: '貝斯' }] });
            ownerProfile.value = profile();
            await mountTab();
            const slots = () => [1, 2, 3, 4, 5].map(n => source(`ogham:${n}`).textContent!);
            for (const t of slots()) { expect(t).toContain('—'); expect(t).not.toContain('無'); }
            ownerProfile.value = profile({ ogham: [{ kind: 1, level: 3, options: [10, 23], slot: 2 }] });
            await nextTick();
            expect(slots()[1]).toContain('貝斯');
            expect(slots()[1]).toContain('等級 3');
            expect(slots()[0]).toContain('無');
            await select('ogham:2');
            expect(title()).toBe('貝斯');
            expect(detail()).toContain('等級3');
            expect(detail()).toContain('選項2 個');
        });
        it('skills: what each gives, and the ranks of the current arcana', async () => {
            openLists('skill');
            useDb({ skill_rank: [{ skill_id: 59120, race: 'base', skill_level: 1, bonus_str: 3 }] });
            skillNameMap.value = { 59120: '示範射擊', 59040: '別的秘法技' };
            ownerProfile.value = profile({ multiClass: arcana(7) });
            await mountTab();
            await select('skill');
            expect(source('skill').textContent).toContain('—');
            expect(detail()).toContain('—');
            ownerProfile.value = profile({ multiClass: arcana(7), skillRanks: { 59120: 18, 59121: 0, 59040: 5 } });
            await nextTick();
            const rows = qa('[data-detail] [data-skill]').map(e => Array.from(e.children, c => c.textContent));
            expect(rows).toEqual([['示範射擊', '3 段'], ['#59121', '練習']]);
            expect(source('skill').textContent).toContain('力量 3');
            expect(qa('[data-detail] [data-source-row]').map(e => e.textContent!)).toEqual([expect.stringMatching(/3 段.*力量3/)]);
        });
        it('title detail lists each title with its stats, leaving out what formats as 0', async () => {
            useDb({ title: [
                { title_id: 1, local_name: '示範稱號', effect: ': : SetParamOnEquip(Str, +34); : : SetParamOnEquip(Dex, +0.4);' },
                { title_id: 2, local_name: '示範第二', effect: ': : SetParamOnEquip(AttMax, +72);' },
            ] });
            ownerProfile.value = profile({ titles: { titleId: 1, optionTitleId: 2 } });
            await mountTab();
            await select('title');
            expect(title()).toBe('稱號');
            const rows = qa('[data-detail] [data-source-row]').map(e => e.textContent!);
            expect(rows).toHaveLength(2);
            expect(rows[0]).toContain('示範稱號');
            expect(rows[0]).toContain('力量34');
            expect(rows[0]).not.toContain('敏捷');
            expect(rows[1]).toContain('示範第二');
            expect(rows[1]).toContain('最大傷害72');
            expect(source('title').textContent).toContain('最大傷害 72、力量 34');
        });
        it('talent and arcana details list their rows', async () => {
            openLists('talent', 'arcana');
            useDb({
                arcana_class_level: [{ level: 9, exp: 100 }, { level: 10, exp: 0 }],
                arcana_class_level_bonus: [{ class_id: 1, level: 10, stat_bonus: '0|0|0|11|0|0|0|0' }],
            });
            ownerStats.value = panel({ charType: 10001 });
            ownerProfile.value = profile({
                talent: { ownedTitleIds: [10116] },
                multiClass: { currentClassId: 1, classes: [{ classId: 1, exp: 6000, arcanaLevel: 10 }] },
            });
            await mountTab();
            await select('talent');
            expect(detail()).toContain('近距離戰鬥');
            expect(detail()).toContain('力量130');
            expect(source('talent').textContent).toContain('…');
            await select('arcana');
            expect(detail()).toContain('元素騎士');
            expect(detail()).toContain('Lv.10');
            expect(detail()).toContain('力量11');
            expect(source('arcana').textContent).toContain('力量 11');
        });
        it('lists the other bonuses under the names of the module', async () => {
            await mountTab();
            const ids = ['title', 'skill', 'passive', 'talent', 'arcana', 'mastery', 'eweca'];
            expect(ids.map(id => source(id).querySelector('span')!.textContent)).toEqual(
                ['稱號', '技能加成', '技能被動', '才能等級加成', '秘法等級加成', '武器傷害加成', '艾維卡']);
            for (const id of ids) expect(source(id).textContent).toContain('—');
        });
        it('lists the event and blessing bonuses among the others only while there are any', async () => {
            const others = () => qa('.sources > [data-source]').map(e => e.dataset.source)
                .filter(id => ['passive', 'condition', 'blessing', 'talent'].includes(id!));
            useDb({ character_condition: [{ condition_id: 1175, local_name: '示範活動' }] });
            ownerEquipment.value = [worn(10, 2)];
            await mountTab();
            expect(others()).toEqual(['passive', 'talent']);
            ownerProfile.value = profile({ blessing: 2 });
            ownerConditions.value = [{ id: 1175, params: '6:f:36;' }];
            await nextTick();
            expect(others()).toEqual(['passive', 'condition', 'blessing', 'talent']);
            expect(source('condition').textContent).toContain('活動增益');
            await select('condition');
            expect(title()).toBe('活動增益');
            expect(detail()).toContain('示範活動');
            expect(detail()).toContain('力量36');
            ownerConditions.value = []; await nextTick();
            expect(title()).toBe('長劍');
            await select('blessing');
            expect(detail()).toContain('第 2 階');
        });
        it('tells under an item which enchant conditions are not met, not which are assumed', async () => {
            useDb({ optionset: [{
                optionset_id: 9, local_name: '示範賦予', description: '示範甲時力量+5\n示範乙時力量+7', option_list: '',
            }] });
            const line = (value: number, func: number) => ({ code: 10, value, cond: { func, a: 5, b: 0 } });
            ownerEquipment.value = [worn(10, 2, { enchantPrefix: 9, prefixEffects: [line(5, 99), line(7, 16)] })];
            ownerConditions.value = [];
            await mountTab();
            expect(qa('[data-detail] [data-condition]').map(e => e.textContent)).toEqual(
                ['條件不符合，沒有生效：示範乙時力量+7']);
            ownerEquipment.value = [worn(10, 2)]; await nextTick();
            expect(qa('[data-condition]')).toEqual([]);
        });
        it('shows an unmet condition without words as not counted, with no text after it', async () => {
            useDb({ optionset: [{
                optionset_id: 9, local_name: '示範賦予', description: '',
                option_list: ': IsSupportRace(2) : SetParamOnEquip(Str, +5);',
            }] });
            ownerProfile.value = profile({ supportRace: 1 });
            ownerEquipment.value = [worn(10, 2, { enchantPrefix: 9, prefixEffects: [{ code: 10, value: 5, condSkill: 2 }] })];
            await mountTab();
            expect(qa('[data-detail] [data-condition]').map(e => e.textContent)).toEqual(['條件不符合，沒有生效']);
        });
        it('Eweca: dashes until the character is read, then the values from the packet', async () => {
            await mountTab();
            await select('eweca');
            expect(source('eweca').textContent).toContain('—');
            expect(detail()).toContain('—');
            const six = (eweca: number) => [0, 0, 0, 0, eweca, 0];
            ownerStats.value = panel({ parts: { str: six(447), int: six(0), dex: six(3), will: six(4), luck: six(5) } });
            await nextTick();
            expect(source('eweca').textContent).toContain('力量 447、敏捷 3、意志 4…');
            expect(document.querySelector('[data-detail-note]')).toBeNull();
            expect(q('[data-source-row]').textContent!.startsWith('艾維卡的月光')).toBe(true);
            for (const text of ['力量447', '敏捷3', '意志4', '幸運5']) expect(detail()).toContain(text);
            expect(detail()).not.toContain('智力');
        });
        it('shows the off hand of set I from pocket 12 when 14 is empty', async () => {
            ownerEquipment.value = [worn(10, 2), worn(12, 3)];
            await mountTab();
            expect(document.querySelector('[data-pocket="14"]')).toBeNull();
            expect(slot(12).textContent).toContain('副手');
            expect(slot(12).textContent).toContain('短劍');
            await select('p:12');
            expect(title()).toBe('短劍');
            expect(source('p:12').getAttribute('aria-pressed')).toBe('true');
            ownerEquipment.value = [worn(10, 2)]; await nextTick();
            expect(title()).toBe('長劍');
            expect(slot(14).textContent).toContain('無');
        });
        it('totems: one box; the detail lists them, each with its tooltip behind its name', async () => {
            openLists('totem');
            ownerEquipment.value = [worn(10, 2)];
            // Colors give the tooltip something to show.
            ownerTotems.value = [{ pocket: 2, eid: 't1', item: { id: 5, metadata: 'ISBSTR:2:4;', colors: ['808080'] } } as never, totem('t2', 1, '')];
            ownerProfile.value = profile();
            await mountTab();
            expect(source('totem').textContent).toBe('圖騰力量 4');
            await select('totem');
            expect(source('totem').getAttribute('aria-pressed')).toBe('true');
            expect(title()).toBe('圖騰');
            const rows = () => qa('[data-detail] [data-source-row]');
            expect(rows().map(r => r.textContent)).toEqual(['圖騰甲力量4']);
            const open = rows()[0].querySelector('button')!;
            expect(document.querySelector('[data-detail] .item-tip')).toBeNull();
            open.click(); await nextTick();
            expect(open.getAttribute('aria-expanded')).toBe('true');
            expect(document.querySelector('[data-detail] .item-tip')).not.toBeNull();
            open.click(); await nextTick();
            expect(document.querySelector('[data-detail] .item-tip')).toBeNull();
            ownerTotems.value = []; await nextTick();
            expect(title()).toBe('圖騰');
            expect(source('totem').textContent).toBe('圖騰無');
            expect(detail()).toContain('無');
        });
        it('starts with the lists of single items folded, the sum in sight, and remembers what is opened', async () => {
            useDb({ skill_rank: [{ skill_id: 59120, race: 'base', skill_level: 1, bonus_str: 3 }] });
            ownerTotems.value = [totem('t1', 5, 'ISBSTR:2:4;'), totem('t2', 5, 'IMITAKD:f:1.8;')];
            ownerProfile.value = profile({ skillRanks: { 59120: 18 } });
            await mountTab();
            const fold = (id: string) => q(`[data-list-fold="${id}"]`);
            await select('totem');
            expect(fold('totem').textContent!.trim()).toBe('各項（2）');
            expect(fold('totem').getAttribute('aria-expanded')).toBe('false');
            expect(q('[data-detail] [data-list-sum]').textContent).toBe('合計秘法額外傷害1.8%力量4');
            expect(qa('[data-detail] [data-source-row]')).toEqual([]);
            fold('totem').click(); await nextTick();
            expect(qa('[data-detail] [data-source-row]')[1].textContent).toContain('秘法額外傷害1.8%');
            await select('skill');
            expect(q('[data-detail] [data-list-sum]').textContent).toBe('合計力量3');
            expect(qa('[data-detail] [data-source-row]')).toEqual([]);
            fold('skill').click(); await nextTick();
            expect(qa('[data-detail] [data-source-row]')).toHaveLength(1);
            w!.unmount(); await mountTab();
            await select('totem');
            expect(fold('totem').getAttribute('aria-expanded')).toBe('true');
            await select('skill');
            expect(fold('skill').getAttribute('aria-expanded')).toBe('true');
            fold('skill').click(); await nextTick();
            expect(qa('[data-detail] [data-source-row]')).toEqual([]);
            await select('totem');
            expect(qa('[data-detail] [data-source-row]')).toHaveLength(2);
        });
        it('totems are a dash before the snapshot', async () => {
            await mountTab();
            expect(source('totem').textContent).toBe('圖騰—');
        });
        it('totems an old recording did not carry are a dash, and left out of the code', async () => {
            ownerProfile.value = profile();
            ownerTotems.value = null;
            await mountTab();
            expect(source('totem').textContent).toBe('圖騰—');
            await select('totem');
            expect(detail()).not.toContain('無');
            await hasCode();
        });
        it('renders item names as text, never as HTML', async () => {
            itemNameMap.value = { 1: '<b data-evil>甲</b>' };
            ownerEquipment.value = [worn(10, 1)];
            await mountTab();
            expect(document.querySelector('[data-evil]')).toBeNull();
            expect(title()).toBe('<b data-evil>甲</b>');
        });
    });

    describe('stats', () => {
        const value = (key: string) => q(`[data-stat="${key}"] [data-value]`).textContent!.trim();
        const first = (n: number) => qa('.group [data-stat]').slice(0, n).map(e => e.dataset.stat);
        const parts = {
            str: [100.04], int: [0], dex: [0], will: [0], luck: [0], balance: [50], attackMin: [0], attackMax: [0],
            base: { life: 0, mana: 0, stamina: 0, defense: 0, protection: 0 },
        };
        it('adds base and sources, drops decimals, marks percents and dashes unknowns', async () => {
            ownerStats.value = panel({ parts: { ...parts, str: [100.5] } });
            ownerProfile.value = profile();
            ownerTotems.value = [totem('t1', 5, 'ISBSTR:2:4;')];
            await mountTab();
            expect(value('str')).toBe('104');
            expect(value('balance')).toBe('50%');
            expect(value('critDamage')).toBe('—');
        });
        it('says that the values may be off after a game update, with the game data version', async () => {
            await mountTab();
            expect(q('[data-stat-note]').textContent!.trim())
                .toBe('遊戲改版後可能失真（遊戲資料 v175）');
        });
        it('shows what a value does not include beside it', async () => {
            ownerEquipment.value = [worn(8, 1)];
            await mountTab();
            expect(q('[data-stat="attackMax"]').textContent).toContain('未含素質換算');
            expect(q('[data-stat="str"]').textContent).not.toContain('未含');
        });
        it('puts the attack stats of the current arcana first', async () => {
            await mountTab();
            expect(first(3)).toEqual(['attackMax', 'attackMin', 'critRate']);
            ownerProfile.value = profile({ multiClass: arcana(3) }); await nextTick();
            expect(first(2)).toEqual(['magicAttack', 'critRate']);
            ownerProfile.value = profile({ multiClass: arcana(8) }); await nextTick();
            expect(first(5)).toEqual(['alchemyFire', 'alchemyWater', 'alchemyWind', 'alchemyEarth', 'critRate']);
        });
        it('tells the cap beside the critical rate', async () => {
            const limits = { str: 0, critical: 14 };
            const parts = { will: [110, 0], luck: [60, 0], critRate: [0, 1, 2] };
            const farm = (facilityId: number) => ({ recorded: true, count: 1, at: 1, items: [{ facilityId, metadata: '' }] }) as never;
            ownerProfile.value = profile({ talent: { ownedTitleIds: [] } });
            await mountTab();
            expect(document.querySelector('[data-crit]')).toBeNull();
            ownerStats.value = panel({ parts, limits }); await nextTick();
            expect(q('[data-crit]').textContent).toBe('上限至少 44%');
            expect(q('[data-crit]').tagName).toBe('SPAN');
            ownerFarm.value = farm(1); await nextTick();
            expect(q('[data-crit]').textContent).toBe('上限 44%');
            ownerStats.value = panel({ parts }); ownerFarm.value = null; await nextTick();
            expect(q('[data-crit]').textContent).toBe('上限未知');
            ownerStats.value = null; await nextTick();
            expect(document.querySelector('[data-crit]')).toBeNull();
        });
        it('folds the stats of no use to the arcana, and remembers when they are opened', async () => {
            const keys = () => qa('.group [data-stat]').map(e => e.dataset.stat);
            await mountTab();
            expect(q('[data-other-stats]')).toBeNull();
            expect(keys()).toContain('magicAttack');
            ownerProfile.value = profile({ multiClass: arcana(9) }); await nextTick();
            expect(keys()).toEqual(['attackMax', 'attackMin', 'critRate', 'critDamage', 'extraDamage', 'arcanaDamage', 'balance', 'armorPierce', 'sharpness', 'str', 'int', 'dex', 'will', 'luck',
                'life', 'mana', 'stamina', 'defense', 'protection', 'magicDefense', 'magicProtection']);
            const fold = q('[data-other-stats]');
            expect([fold.textContent!.trim(), fold.getAttribute('aria-expanded')]).toEqual(['其他素質（5 項）', 'false']);
            fold.click(); await nextTick();
            expect(keys().slice(-2)).toEqual(['magicAttack', 'alchemy']);
            w!.unmount(); await mountTab();
            expect(q('[data-other-stats]').getAttribute('aria-expanded')).toBe('true');
            q('[data-other-stats]').click(); await nextTick();
        });
        it('says the caps are unknown only when a value may be over one', async () => {
            const note = () => q('[data-stat-note]').textContent!;
            const over = { ...parts, str: [2000] };
            await mountTab();
            expect(note()).not.toContain('上限未知');
            ownerStats.value = panel({ parts: over }); await nextTick();
            expect(note()).toContain('上限未知');
            ownerStats.value = panel({ parts: over, limits: { str: 0, int: 0, dex: 0, will: 0, luck: 0, balance: 0 } });
            await nextTick();
            expect(note()).not.toContain('上限未知');
        });
        it('copies "label value" from the context menu', async () => {
            const writeText = vi.fn().mockResolvedValue(undefined);
            stubClipboard(writeText);
            ownerStats.value = panel({ parts });
            await mountTab();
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

        it('starts with the sixteen groups; expanding all lists every slot', async () => {
            ownerEquipment.value = [worn(10, 2)];
            await mountTab();
            expect(groupRows()).toHaveLength(16);
            expect(itemRows()).toHaveLength(0);
            expect(qa('[data-table] thead th')).toHaveLength(28);
            await expandAll();
            expect(itemRows().length).toBeGreaterThan(20);
            expect(names().join()).toContain('長劍');
            expect(q('[data-expand-all]').textContent).toContain('全部收合');
            await expandAll();
            expect(itemRows()).toHaveLength(0);
        });
        it('hides the columns of no use to the arcana until asked', async () => {
            const heads = () => qa('[data-table] thead th').map(e => e.textContent!.trim());
            const wide = () => new Set(qa('[data-table] tr').map(r => r.children.length));
            ownerProfile.value = profile({ multiClass: arcana(7) });
            await mountTab();
            expect(heads()).toHaveLength(23);
            expect(heads().slice(1, 6)).toEqual(['最大傷害', '最小傷害', '暴擊率', '暴擊率上限', '暴擊傷害']);
            expect(wide()).toEqual(new Set([23]));
            const button = q('[data-other-columns]');
            expect(button.textContent!.trim()).toBe('顯示全部欄位（還有 5 欄）');
            button.click(); await nextTick();
            expect(button.textContent!.trim()).toBe('只顯示主要欄位');
            expect(heads().slice(-5)[0]).toBe('魔法攻擊力');
            expect(wide()).toEqual(new Set([28]));
            button.click(); await nextTick();
            ownerProfile.value = profile({ multiClass: arcana(2) }); await nextTick();
            expect(q('[data-other-columns]')).toBeNull();
            expect(heads().slice(0, 2)).toEqual(['來源', '魔法攻擊力']);
            expect(heads()).toHaveLength(28);
        });
        it('counts the ego weapon in the cap, and names it in the table only', async () => {
            useDb({ ego_ability: [{ ego_ability_id: 10105, ego_weapon_type: 1, local_name: '示範', description: '武器最終暴擊機率[5%]增加 (超過上限套用)', max_level: 1 }] });
            const limits = { str: 0, critical: 14 };
            const farm = { recorded: true, count: 0, at: 1, items: [] } as never;
            ownerFarm.value = farm;
            ownerEquipment.value = [worn(10, 2)];
            ownerProfile.value = profile({ talent: { ownedTitleIds: [] }, egoWeapons: [{ eid: 'e10', type: 1, options: '105:1' }] });
            ownerStats.value = panel({ parts: { will: [110, 0], luck: [60, 0], critRate: [0, 1, 2] }, limits });
            await mountTab();
            expect(q('[data-crit]').textContent).toBe('上限 49%');
            expect(q('[data-stat-note]').parentElement!.textContent).not.toMatch(/示範|實際暴擊率/);
            await expandAll();
            const n = qa('[data-table] thead th').findIndex(c => c.textContent === '暴擊率上限');
            const row = itemRows().find(r => r.querySelector('[data-row-sub]'))!;
            expect([row.querySelector('.name')!.textContent, row.querySelector('[data-row-sub]')!.textContent, row.children[n].textContent!.trim()])
                .toEqual(['精靈武器', '示範', '5%']);
            expect(groupRows()[1].children[n].textContent!.trim()).toBe('5%');
            expect(q('[data-table] tfoot tr').children[n].textContent!.trim()).toBe('49%');
            await weaponSet(1);
            expect(document.querySelector('[data-row-sub]')).toBeNull();
            expect(q('[data-table] tfoot tr').children[n].textContent!.trim()).toBe('44%');
        });
        it('writes the parts of the cap of the critical rate beside the rate, and what was not read as lacking', async () => {
            const label = '暴擊率上限';
            const at = (row: Element) => {
                const n = qa('[data-table] thead th').findIndex(c => c.textContent === label);
                return row.children[n].textContent!.trim();
            };
            const group = (text: string) => at(groupRows().find(r => r.querySelector('th')!.textContent!.includes(text))!);
            const item = (text: string) => at(itemRows().find(r => r.textContent!.includes(text))!);
            ownerProfile.value = profile({ talent: { ownedTitleIds: [] } });
            ownerStats.value = panel({ limits: { str: 0, critical: 14 } });
            await mountTab();
            await expandAll();
            expect(['基礎值', '才能', '秘法同步', '農場', '武器'].map(group)).toEqual(['30%', '—', '14%', '缺', '—']);
            expect([item('暴擊率基礎上限'), item('秘法等級獎勵')]).toEqual(['30%', '14%']);
            expect([at(q('[data-unsorted-row]')), at(q('[data-table] tfoot tr'))]).toEqual(['—', '44%']);
            // It is no stat, so the stat panel does not have it; the detail of its source does.
            expect(document.querySelector('[data-stat="critCap"]')).toBeNull();
            q('[data-source="arcana"]').click(); await nextTick();
            expect(q('[data-detail]').textContent).toContain('合計暴擊率上限14%');
            q('[data-source="farm"]').click(); await nextTick();
            expect(q('[data-detail]').textContent).not.toContain('暴擊率上限');
            q('[data-source="arcana"]').click(); await nextTick();
            ownerStats.value = panel({}); await nextTick();
            expect([group('秘法同步'), at(q('[data-table] tfoot tr'))]).toEqual(['缺', '—']);
            expect(q('[data-detail]').textContent).not.toContain('暴擊率上限');
        });
        it('has the piercing level behind the armour pierce: what each worn item gives, by weapon set', async () => {
            ownerEquipment.value = [worn(10, 2, { metadata: 'LP:1:5;' }), worn(11, 3, { metadata: 'LP:1:7;' }), worn(9, 1, { metadata: 'LP:1:3;' })];
            await mountTab();
            await expandAll();
            const heads = qa('[data-table] thead th').map(e => e.textContent!.trim());
            const n = heads.indexOf('銳利');
            expect(heads[n - 1]).toBe('防禦貫通');
            const at = (row: Element) => row.children[n].textContent!.trim();
            const item = (text: string) => at(itemRows().find(r => r.textContent!.includes(text))!);
            const total = () => at(q('[data-table] tfoot tr'));
            const stat = () => q('[data-stat="sharpness"] [data-value]').textContent;
            expect([item('長劍'), item('頭盔'), at(groupRows()[1]), at(groupRows()[2]), total(), stat()]).toEqual(['5', '3', '5', '3', '8', '8']);
            expect([at(groupRows()[0]), at(q('[data-unsorted-row]'))]).toEqual(['—', '—']);
            expect(q('[data-stat="armorPierce"]').nextElementSibling!.getAttribute('data-stat')).toBe('sharpness');
            await weaponSet(1);
            expect([item('短劍'), total(), stat()]).toEqual(['7', '10', '10']);
        });
        it('says that the piercing level cannot be told when the main hand has none', async () => {
            ownerEquipment.value = [worn(10, 2), worn(9, 1, { metadata: 'LP:1:3;' })];
            await mountTab();
            const n = qa('[data-table] thead th').findIndex(e => e.textContent!.trim() === '銳利');
            expect([groupRows()[1], q('[data-table] tfoot tr')].map(r => r.children[n].textContent!.trim())).toEqual(['缺', '—']);
            expect(q('[data-stat="sharpness"] [data-value]').textContent).toBe('—');
        });
        it('expands one group with its own button', async () => {
            await mountTab();
            const button = groupRows()[1].querySelector('button')!; // 武器
            expect(button.getAttribute('aria-expanded')).toBe('false');
            button.click(); await nextTick();
            expect(button.getAttribute('aria-expanded')).toBe('true');
            expect(itemRows()).toHaveLength(2);
        });
        it('lists set II weapons after the switch', async () => {
            ownerEquipment.value = [worn(10, 2), worn(11, 3), worn(13, 1), worn(14, 4)];
            await mountTab();
            await expandAll();
            await weaponSet(1);
            expect(names().slice(1, 3).join()).toContain('短劍');
            expect(names().slice(1, 3).join()).toContain('頭盔');
            expect(names().join()).not.toContain('長劍');
        });
        it('opens the base into what it is made of, and keeps the arcana levels out of the arcana row', async () => {
            useDb({
                skill_rank: [{ skill_id: 100, race: 'base', skill_level: 1, bonus_str: 3 }],
                arcana_class_level: [{ level: 9, exp: 100 }, { level: 10, exp: 0 }],
                arcana_class_level_bonus: [{ class_id: 1, level: 10, stat_bonus: '0|0|0|11|0|0|0|0' }],
                arcana_awakening_level: [{ awakening_level: 1, exp: 0 }],
                arcana_awakening_bonus: [{ class_id: 1, awakening_level: 1, attack_min: 6 }],
            });
            ownerProfile.value = profile({
                skillRanks: { 100: 1 }, trainingTalent: 17,
                multiClass: { currentClassId: 1, classes: [{ classId: 1, exp: 6000, arcanaLevel: 1, awakeningExp: 5 }] },
            });
            ownerStats.value = panel({ level: 100, exploLevel: 5, parts: { str: [500] } });
            await mountTab();
            const head = (label: string) => groupRows().find(r => r.textContent!.includes(label))!.querySelector('th')!.textContent!;
            expect(head('基礎值').trim()).toBe('基礎值');
            expect(head('秘法同步・覺醒').trim()).toBe('秘法同步・覺醒');
            expect(groupRows().some(r => r.textContent!.includes('技能加成'))).toBe(false);
            await expandAll();
            for (const text of ['初始值', '等級 100', '探險等級 5', '技能加成', '秘法等級加成', '未知差值', '覺醒']) {
                expect(names().join('|')).toContain(text);
            }
            expect(names().join('|')).not.toContain('Lv.10');
            expect(document.body.textContent).not.toContain('已含在基礎素質');

            // The rows that are a sum open once more, one by one; opening all groups leaves them closed.
            const kids = () => qa('[data-child-row]');
            const toggle = (label: string) => qa('[data-children-toggle]').find(b => b.textContent!.includes(label))!;
            const str = (row: Element) => {
                const n = qa('[data-table] thead th').findIndex(c => c.textContent === '力量');
                return row.children[n].textContent!.trim();
            };
            expect(kids()).toEqual([]);
            expect(qa('[data-children-toggle]').map(b => b.textContent!.trim()).some(t => t.includes('初始值'))).toBe(false);
            expect(toggle('技能加成').getAttribute('aria-expanded')).toBe('false');
            const total = str(q('[data-table] tfoot tr'));
            toggle('技能加成').click(); await nextTick();
            expect(toggle('技能加成').getAttribute('aria-expanded')).toBe('true');
            expect(kids()).toHaveLength(1);
            expect(kids()[0].querySelector('th')!.textContent).toContain('段位 F');
            expect(str(kids()[0])).toBe('3');
            expect(str(toggle('技能加成').closest('tr')!)).toBe('3');
            expect(str(q('[data-table] tfoot tr'))).toBe(total);
            toggle('等級 100').click(); await nextTick();
            expect(kids().map(r => r.querySelector('th')!.textContent!.trim()).join('|')).toContain('每級成長');
            await expandAll();
            expect(kids()).toEqual([]);
        });
        it('dims a farm row that gives nothing', async () => {
            useDb({ farm_facility: [{ facility_id: 602, local_name: '示範寵物小屋', description: '休息中效果 - 力量 +5, 敏捷 +3' }] });
            ownerFarm.value = { recorded: true, count: 1, at: 0, items: [{ facilityId: 602, metadata: 'PHSLOT1:8:1;' }] };
            await mountTab();
            await expandAll();
            const row = (text: string) => itemRows().find(r => r.textContent!.includes(text))!;
            expect(row('第 1 格').classList).not.toContain('dim');
            expect(row('第 2 格').classList).toContain('dim');
        });
        it('shows a farm row by its name and short state, not by the label of the module', async () => {
            useDb({ farm_facility: [{ facility_id: 602, local_name: '示範寵物小屋', description: '休息中效果 - 力量 +5, 敏捷 +3' }] });
            ownerFarm.value = { recorded: true, count: 1, at: 0, items: [{ facilityId: 602, metadata: 'PHSLOT1:8:1;' }] };
            await mountTab();
            await expandAll();
            const head = (text: string) => names().find(n => n.includes(text))!;
            expect(head('第 1 格')).not.toContain('寵物小屋（');
            expect(head('第 1 格')).not.toContain('沒有寵物');
            expect(head('第 2 格')).toContain('沒有寵物');
            expect(head('第 2 格')).not.toContain('寵物小屋（');
        });
        it('tells the awakenings under the name of an echo stone, and what the weapon damage comes from', async () => {
            useDb({
                metalware_realview: [{ ability_code: 'SkillVar2:23002', initial_value: 1, value_per_level: 1, standard: 1, description: '示範最大傷害值 (每1等級增加1)', local_name: '增加' }],
                skill_rank: [{ skill_id: 23002, race: 'base', skill_level: 18, var1: 13, var2: 26 }],
                skill: [{ skill_id: 23002, local_name: '示範格鬥' }],
            });
            ownerEquipment.value = [worn(62, 1, { metadata: 'MIESBG:4:30;', awakening: [{ code: 155, level: 17, skill: 23002, var: 2 }] }), worn(63, 2)];
            ownerProfile.value = profile({ skillRanks: { 23002: 18 } });
            ownerStats.value = panel({ parts: { weaponAttack: { melee: [13, 43] } } });
            await mountTab();
            await expandAll();
            expect(qa('[data-row-awakening]').map(e => e.textContent)).toEqual(['示範最大傷害值 +17']);
            const toggle = qa('[data-children-toggle]').find(b => b.textContent!.includes('手上武器種類的傷害'))!;
            toggle.click(); await nextTick();
            const heads = qa('[data-table] thead th').map(c => c.textContent);
            expect(qa('[data-child-row]').map(r => [r.children[0].textContent!.trim(), r.children[heads.indexOf('最大傷害')].textContent!.trim()]))
                .toEqual([['技能示範格鬥', '26'], ['回音石示範最大傷害值', '17']]);
        });
        it('does not mention the lines that have no column', async () => {
            useDb({ title: [{ title_id: 1, local_name: '示範稱號', effect: ': : SetParamOnEquip(Hurry, +2);' }] });
            ownerProfile.value = profile({ titles: { titleId: 1 } });
            await mountTab();
            await expandAll();
            expect(names().find(n => n.includes('示範稱號'))).not.toContain('未計入');
        });
        it('says that a special upgrade without figures is not counted', async () => {
            ownerEquipment.value = [worn(10, 2, { special: { type: 1024, level: 99 } })];
            await mountTab();
            await expandAll();
            expect(names().filter(n => n.includes('缺數值，沒有計入')).map(n => n.includes('特殊改造'))).toEqual([true]);
        });
        it('offers the item name only on rows that are items', async () => {
            useDb({ ogham_script: [{ ogham_script_id: 1, short_name: '貝斯' }] });
            ownerEquipment.value = [worn(10, 2)];
            ownerProfile.value = profile({ ogham: [{ kind: 1, level: 3, options: [], slot: 1 }] });
            await mountTab();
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
            await mountTab();
            const column = (label: string) => qa('[data-table] thead th').findIndex(c => c.textContent === label) - 1;
            const cell = (row: Element, label: string) => row.querySelectorAll('td')[column(label)].textContent!.trim();
            const row = q('[data-unsorted-row]');
            expect(row.querySelector('th')!.textContent!.trim()).toBe('未知差值');
            expect(row.querySelector('button')).toBeNull();
            expect(cell(row, '力量')).toBe('-7');
            expect(cell(row, '防禦')).toBe('0');
            expect(cell(row, '暴擊傷害')).toBe('—');
            const rows = qa('[data-table] tr');
            expect(rows.indexOf(row)).toBe(rows.length - 2);
            const total = q('[data-table] tfoot tr');
            expect(cell(total, '力量')).toBe('100');
            // 7 from the hat and 9 that strength gives.
            expect(cell(total, '防禦')).toBe('16');
            await expandAll();
            expect(qa('[data-table] tr').indexOf(q('[data-unsorted-row]'))).toBe(qa('[data-table] tr').length - 2);
            expect(document.body.textContent).not.toMatch(/未歸類|只供對照|未計入/);
        });
        it('shows a dash for no data and ends with the stat row', async () => {
            ownerEquipment.value = [worn(8, 1)];
            await mountTab();
            const cells = (row: Element) => Array.from(row.querySelectorAll('td')).map(c => c.textContent!.trim());
            const defense = qa('[data-table] thead th').findIndex(c => c.textContent === '防禦') - 1;
            expect(cells(groupRows()[2])[defense]).toBe('7');
            expect(cells(groupRows()[1])[defense]).toBe('—');
            expect(cells(q('[data-table] tfoot tr'))[defense]).toBe('—');
        });
    });

    describe('unread sources', () => {
        const unread = () => qa('[data-gear-unread]').map(e => e.textContent!.trim());
        const all = profile({
            titles: { titleId: 0, optionTitleId: 0 }, talent: { grandmasterTalentId: 255, ownedTitleIds: [] },
            multiClass: arcana(0), ogham: [], skillRanks: {}, egoWeapons: [], blessing: 0,
        }) as Record<string, unknown>;
        function readAll() {
            ownerProfile.value = all as never;
            ownerTotems.value = [];
            ownerConditions.value = [];
            ownerFarm.value = { recorded: true, count: 0, at: 0, items: [] };
        }

        it('says which are missing from the numbers, once a snapshot exists', async () => {
            await mountTab();
            expect(unread()).toEqual([]);
            readAll(); await nextTick();
            expect(unread()).toEqual([]);
            ownerProfile.value = { ...all, talent: null } as never;
            ownerFarm.value = null; await nextTick();
            expect(unread()).toEqual(['未讀到：農場物品、才能，素質會少算']);
        });
        it('says nothing while the tables load', async () => {
            ownerProfile.value = profile();
            mountNow();
            expect(unread()).toEqual([]);
            await flushPromises();
            expect(unread()).toHaveLength(1);
        });
        it('judges the frozen input while auto-update is off', async () => {
            settingsStorage.setItem('equipmentAutoFetch', 'false');
            readAll();
            ownerFarm.value = null;
            await mountTab();
            q('[data-refresh]').click(); await nextTick();
            expect(unread()).toEqual(['未讀到：農場物品，素質會少算']);
            readAll(); await nextTick();
            expect(unread()).toEqual(['未讀到：農場物品，素質會少算']);
            q('[data-refresh]').click(); await nextTick();
            expect(unread()).toEqual([]);
        });
    });

    describe('game data', () => {
        const values = () => qa('[data-stat] [data-value]').map(e => e.textContent!.trim());
        const warnings = () => qa('[data-gear-warning]').map(e => e.textContent!.trim());
        const str = () => q('[data-stat="str"] [data-value]').textContent!.trim();

        it('is read once, however often the character changes', async () => {
            const read = useDb();
            ownerProfile.value = profile();
            await mountTab();
            for (const n of [1, 2, 3]) {
                ownerStats.value = panel({ parts: { str: [100 + n] } });
                ownerEquipment.value = [worn(8, n)];
                await nextTick();
            }
            await weaponSet(1);
            expect(str()).toBe('103');
            expect(read).toHaveBeenCalledTimes(TABLES.length);
        });
        it('opens with a warning when the database has no gear tables', async () => {
            useDb({}, TABLES);
            ownerEquipment.value = [worn(10, 2)];
            await mountTab();
            expect(title()).toBe('長劍');
            const text = '缺少計算素質用的遊戲資料，素質會少算很多，請把 gamedata 資料夾一起更新';
            expect(warnings()).toEqual([text, text]);
        });
        it('names only the tables that are missing', async () => {
            useDb({}, ['title', 'skill']);
            await mountTab();
            expect(warnings()[0]).toBe('遊戲資料不完整，素質會少算：title、skill');
        });
        it('reads the missing tables again when the tab is opened again', async () => {
            useDb({}, ['title']);
            ownerStats.value = panel({ parts: { str: [100] } });
            const shown = ref(true);
            w = mount(defineComponent({ setup: () => () => h(KeepAlive, () => (shown.value ? h(EquipmentTab) : null)) }),
                { attachTo: document.body });
            await flushPromises();
            expect(warnings()).not.toEqual([]);
            const read = useDb();
            shown.value = false; await nextTick();
            shown.value = true; await flushPromises();
            expect(read).toHaveBeenCalledTimes(TABLES.length);
            expect(warnings()).toEqual([]);
            expect(str()).toBe('100');
            shown.value = false; await nextTick();
            shown.value = true; await flushPromises();
            expect(read).toHaveBeenCalledTimes(TABLES.length);
        });
        it('shows only dashes when equipment arrived without a snapshot', async () => {
            ownerEquipment.value = [worn(8, 1), worn(10, 2)];
            await mountTab();
            expect(new Set(values().flatMap(v => v.split('／')))).toEqual(new Set(['—']));
            expect(warnings()).toEqual([]);
        });
        it('computes from the frozen data while auto-update is off', async () => {
            ownerStats.value = panel({ parts: { str: [100] } });
            await mountTab();
            q('[role="switch"]').click(); await nextTick();
            ownerStats.value = panel({ parts: { str: [200] } }); await nextTick();
            await weaponSet(1);
            expect(str()).toBe('100');
            q('[data-refresh]').click(); await nextTick();
            expect(str()).toBe('200');
        });
        it('goes back to the main hand when the selected source is gone', async () => {
            ownerEquipment.value = [worn(10, 2)];
            ownerProfile.value = profile({ blessing: 4 });
            await mountTab();
            await select('blessing');
            expect(title()).toBe('布蘿妮的祝福');
            ownerProfile.value = profile({ blessing: 0 });
            await nextTick();
            expect(title()).toBe('長劍');
            expect(source('p:10').getAttribute('aria-pressed')).toBe('true');
        });
        it('shows dashes and says so while loading, without a warning', async () => {
            useDb().mockReturnValue(new Promise(() => {}));
            ownerStats.value = panel({ parts: { str: [100] } });
            ownerEquipment.value = [worn(10, 2)];
            mountNow();
            expect(str()).toBe('—');
            expect(document.body.textContent).toContain('讀取遊戲資料中');
            expect(warnings()).toEqual([]);
            expect(title()).toBe('長劍');
        });
        it('shows a rune without a name as a dash while loading, by its kind when the table is missing', async () => {
            ownerProfile.value = profile({ ogham: [{ kind: 7, level: 3, options: [], slot: 1 }] });
            useDb().mockReturnValue(new Promise(() => {}));
            mountNow();
            const rune = () => source('ogham:1').querySelectorAll('span')[1]!.textContent;
            expect(rune()).toBe('—');
            w!.unmount(); document.body.innerHTML = '';
            useDb({}, ['ogham_script']);
            await mountTab();
            expect(rune()).toBe('#7');
        });
        it('may be left before the tables arrive', async () => {
            const done: (() => void)[] = [];
            useDb().mockImplementation(() => new Promise(r => done.push(() => r([{}]))));
            const error = vi.spyOn(console, 'error');
            mountNow();
            w!.unmount(); w = null;
            done.forEach(d => d());
            await flushPromises();
            expect(error).not.toHaveBeenCalled();
        });
    });

    it('slot context menu copies name, id and tooltip text; weapon cell also toggles I/II', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        stubClipboard(writeText);
        ownerEquipment.value = [worn(8, 1), worn(10, 2)];
        await mountTab();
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
