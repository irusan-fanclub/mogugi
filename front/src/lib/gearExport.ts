// gearExport.ts — the payload behind 分享配裝: the worn set, in the shape the
// 魔古工坊 配裝模擬 page (mabinogi.elden-mogu.com/gpupu/) reads back.
//
// Field names deliberately match IndexItem and ownerPanel, so the exporter
// stays a near-passthrough and a new stat field needs no format bump. Only
// `format` and `version` are a promise to that page.
import type { IndexItem } from './itemIndex';
import type { ownerEquipmentItem, ownerPanel } from '@/protocols';
import { EQUIP_SLOTS } from './equipStats';

export const GEAR_EXPORT_FORMAT = 'mogugi-gear';
export const GEAR_EXPORT_VERSION = 1;

export interface GearExportSlot {
    pocket: number;
    id: number;
    name?: string;
    defense?: number;
    protection?: number;
    attackMin?: number;
    attackMax?: number;
    critical?: number;
    balance?: number;
    prefixEffects?: IndexItem['prefixEffects'];
    suffixEffects?: IndexItem['suffixEffects'];
    blessEffects?: IndexItem['blessEffects'];
    relicEffects?: IndexItem['relicEffects'];
    metalware?: IndexItem['metalware'];
    metadata?: string;
    colors?: string[];
}

export interface GearExport {
    format: typeof GEAR_EXPORT_FORMAT;
    version: number;
    exported_at: string;
    app?: string;
    data_source?: string;
    entity?: string;
    slots: GearExportSlot[];
    panel?: ownerPanel;
}

// Pockets the character actually wears. Anything else in the snapshot (bags,
// bank, the back weapon set's contents when unused) is not part of a build.
const WORN_POCKETS = new Set(EQUIP_SLOTS.map(s => s.pocket));

// Drop undefined, '' and 0: the receiving page treats absent as none, and the
// payload goes through a clipboard.
function compact<T extends object>(o: T): T {
    const out = {} as T;
    for (const [k, v] of Object.entries(o)) {
        if (v === undefined || v === null || v === '' || v === 0) continue;
        if (Array.isArray(v) && v.length === 0) continue;
        (out as Record<string, unknown>)[k] = v;
    }
    return out;
}

export function slotOf(e: ownerEquipmentItem, nameOf?: (id: number) => string | undefined): GearExportSlot {
    const it = e.item;
    return compact<GearExportSlot>({
        pocket: e.pocket,
        id: it.id,
        name: nameOf?.(it.id),
        defense: it.defense,
        protection: it.protection,
        attackMin: it.attackMin,
        attackMax: it.attackMax,
        critical: it.critical,
        balance: it.balance,
        prefixEffects: it.prefixEffects,
        suffixEffects: it.suffixEffects,
        blessEffects: it.blessEffects,
        relicEffects: it.relicEffects,
        metalware: it.metalware,
        metadata: it.metadata,
        colors: it.colors,
    });
}

export interface GearExportInput {
    equipment: ownerEquipmentItem[];
    panel?: ownerPanel | null;
    characterName?: string;
    appVersion?: string;
    dataSource?: string;
    nameOf?: (id: number) => string | undefined;
    now?: Date;
}

// buildGearExport never carries the entity id (eid): it identifies a session,
// not an item, and the payload is meant to be pasted somewhere else.
export function buildGearExport(input: GearExportInput): GearExport {
    const slots = input.equipment
        .filter(e => WORN_POCKETS.has(e.pocket))
        .sort((a, b) => a.pocket - b.pocket)
        .map(e => slotOf(e, input.nameOf));
    const out: GearExport = {
        format: GEAR_EXPORT_FORMAT,
        version: GEAR_EXPORT_VERSION,
        exported_at: (input.now ?? new Date()).toISOString(),
        slots,
    };
    if (input.appVersion) out.app = input.appVersion;
    if (input.dataSource) out.data_source = input.dataSource;
    if (input.characterName) out.entity = input.characterName;
    if (input.panel) out.panel = input.panel;
    return out;
}

export function gearExportText(input: GearExportInput): string {
    return JSON.stringify(buildGearExport(input));
}
