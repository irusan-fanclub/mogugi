import { describe, expect, it } from 'vitest';
import { GEAR_EXPORT_FORMAT, buildGearExport, gearExportText, slotOf } from './gearExport';
import type { ownerEquipmentItem, ownerPanel } from '@/protocols';

const item = (over: Partial<ownerEquipmentItem['item']> = {}) => ({
    id: 40745, qty: 1, storage: 'inventory', container: '', x: 0, y: 0, ...over,
}) as ownerEquipmentItem['item'];

const worn = (pocket: number, over = {}): ownerEquipmentItem => ({
    pocket, eid: `eid-${pocket}`, item: item(over),
});

const NOW = new Date('2026-12-15T11:30:00.000Z');
const base = { equipment: [worn(10)], now: NOW };

describe('buildGearExport', () => {
    it('stamps the format and version the 配裝模擬 page checks', () => {
        const out = buildGearExport(base);
        expect(out.format).toBe(GEAR_EXPORT_FORMAT);
        expect(out.format).toBe('mogugi-gear');
        expect(out.version).toBe(1);
        expect(out.exported_at).toBe('2026-12-15T11:30:00.000Z');
    });

    it('keeps only worn pockets, in pocket order', () => {
        const out = buildGearExport({
            ...base,
            equipment: [worn(13), worn(100), worn(5), worn(10), worn(62)],
        });
        expect(out.slots.map(s => s.pocket)).toEqual([5, 10, 13, 62]);
    });

    it('never exports the entity id', () => {
        const out = buildGearExport(base);
        expect(JSON.stringify(out)).not.toContain('eid-10');
        expect(out.slots[0]).not.toHaveProperty('eid');
    });

    it('carries the stat fields and effect lines the page adds up', () => {
        const s = slotOf(worn(10, {
            attackMin: 8, attackMax: 13, critical: 10, balance: 20, defense: 0,
            prefixEffects: [{ code: 16, value: 12 }],
            suffixEffects: [{ code: 16, value: 9, condSkill: 23002, condRank: 4 }],
            metalware: [{ id: 1, level: 20 }],
            metadata: 'MDEF:4:3;MPROT:4:2',
        }));
        expect(s).toMatchObject({
            pocket: 10, id: 40745, attackMin: 8, attackMax: 13, critical: 10, balance: 20,
            prefixEffects: [{ code: 16, value: 12 }],
            suffixEffects: [{ code: 16, value: 9, condSkill: 23002, condRank: 4 }],
            metalware: [{ id: 1, level: 20 }],
            metadata: 'MDEF:4:3;MPROT:4:2',
        });
        expect(s).not.toHaveProperty('defense');
    });

    it('drops empty values so the clipboard payload stays small', () => {
        const s = slotOf(worn(10, { defense: 0, prefixEffects: [], colors: [] }));
        expect(Object.keys(s).sort()).toEqual(['id', 'pocket']);
    });

    it('looks names up when a map is given and omits them when it is not', () => {
        expect(slotOf(worn(10), id => (id === 40745 ? '基本型人偶手把' : undefined)).name)
            .toBe('基本型人偶手把');
        expect(slotOf(worn(10)).name).toBeUndefined();
        expect(slotOf(worn(10), () => undefined).name).toBeUndefined();
    });

    it('includes the panel, character and versions only when supplied', () => {
        const panel = { attackMax: 25, defenseMod: 6 } as unknown as ownerPanel;
        const full = buildGearExport({ ...base, panel, characterName: '咕噗噗', appVersion: '0.7.0', dataSource: 'tw-v173' });
        expect(full.panel).toBe(panel);
        expect(full.entity).toBe('咕噗噗');
        expect(full.app).toBe('0.7.0');
        expect(full.data_source).toBe('tw-v173');

        const bare = buildGearExport(base);
        expect(bare).not.toHaveProperty('panel');
        expect(bare).not.toHaveProperty('entity');
        expect(bare).not.toHaveProperty('app');
        expect(bare).not.toHaveProperty('data_source');
    });

    it('handles an empty worn set without throwing', () => {
        expect(buildGearExport({ equipment: [], now: NOW }).slots).toEqual([]);
    });

    it('gearExportText round-trips through JSON', () => {
        const text = gearExportText({ ...base, characterName: '咕噗噗' });
        expect(JSON.parse(text)).toEqual(buildGearExport({ ...base, characterName: '咕噗噗' }));
    });
});
