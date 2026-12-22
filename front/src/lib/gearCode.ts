// gearCode.ts — the character's raw gear as a copyable `mogugi-gear:1:` code (pure; no Vue).
import type { ownerEquipmentItem, ownerPanel, ownerProfile } from '@/protocols';
import type { FarmRecord } from './characterInfo';
import { deflateToBase64Url } from './deflateText';

export const GEAR_PREFIX = 'mogugi-gear:1:';

export interface GearInput {
    name: string;
    panel: ownerPanel | null;
    profile: ownerProfile | null;
    equipment: ownerEquipmentItem[];
    totems: ownerEquipmentItem[] | null;
    farm: FarmRecord | null;
    version: string;
    now: Date;
}

const UNUSED_ITEM_FIELDS = ['storage', 'container', 'x', 'y', 'colors', 'pocket'] as const;

/** Metadata keys whose values are player names. */
const NAME_KEYS = new Set(['OWNER', 'LSOW', 'MKNAME', 'IMDN', 'AUTHOR']);

const stripNames = (metadata: string) =>
    metadata.split(';').filter(entry => !NAME_KEYS.has(entry.split(':', 1)[0]!)).join(';');

function gearItem({ pocket, item }: ownerEquipmentItem) {
    const out: Record<string, unknown> = { ...item };
    for (const field of UNUSED_ITEM_FIELDS) delete out[field];
    if (item.metadata) out.metadata = stripNames(item.metadata);
    return { pocket, item: out };
}

function localIso(d: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    const offset = -d.getTimezoneOffset();
    const abs = Math.abs(offset);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
        + `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
        + `${offset < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** A field is left out when it was never read; empty means read and none. */
export function buildGear(i: GearInput): Record<string, unknown> {
    const { ogham, skillRanks, egoWeapons, ...profile } = i.profile ?? {};
    const gear: Record<string, unknown> = {
        v: 1,
        capturedAt: localIso(i.now),
        mogugi: i.version,
    };
    if (i.name) gear.name = i.name;
    gear.panel = i.panel;
    gear.profile = i.profile && profile;
    gear.items = i.equipment.map(gearItem);
    if (i.farm?.recorded) gear.farm = i.farm.items.map(f => ({ facility: f.facilityId, text: f.metadata }));
    if (ogham) gear.ogham = ogham;
    // Totems arrive with the snapshot, so without a profile they are unread.
    if (i.profile && i.totems) gear.totems = i.totems.map(gearItem);
    if (skillRanks) gear.skillRanks = skillRanks;
    // Matched here, not in the backend, so that moved gear keeps its weapon.
    if (egoWeapons) {
        gear.egoWeapons = i.equipment.flatMap(({ pocket, eid }) => egoWeapons
            .filter(w => w.eid === eid)
            .map(({ type, options }) => ({ pocket, type, options })));
    }
    return gear;
}

export async function encodeGear(i: GearInput): Promise<string> {
    return GEAR_PREFIX + await deflateToBase64Url(JSON.stringify(buildGear(i)));
}
