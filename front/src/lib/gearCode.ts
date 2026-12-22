// gearCode.ts — the character's raw gear as a copyable `mogugi-gear:1:` code (pure; no Vue).
import type { ownerEquipmentItem, ownerPanel, ownerProfile } from '@/protocols';
import type { FarmRecord } from './characterInfo';
import { deflateToBase64Url } from './deflateText';

export const GEAR_PREFIX = 'mogugi-gear:1:';

export interface GearInput {
    name: string;
    hideName: boolean;
    panel: ownerPanel | null;
    profile: ownerProfile | null;
    equipment: ownerEquipmentItem[];
    totems: ownerEquipmentItem[];
    farm: FarmRecord | null;
    version: string;
    now: Date;
}

const UNUSED_ITEM_FIELDS = ['storage', 'container', 'x', 'y', 'colors', 'pocket'] as const;
const NAME_KEYS = ['LSOW', 'OWNER'];

// Metadata is `KEY:type:value;` repeated; surviving entries stay byte for byte.
function withoutName(metadata: string, name: string): string {
    return metadata.split(';').filter(entry => {
        const [key, , ...value] = entry.split(':');
        return !NAME_KEYS.includes(key) && !(name && value.join(':') === name);
    }).join(';');
}

function gearItem({ pocket, item }: ownerEquipmentItem, i: GearInput) {
    const out: Record<string, unknown> = { ...item };
    for (const field of UNUSED_ITEM_FIELDS) delete out[field];
    if (i.hideName && item.metadata !== undefined) out.metadata = withoutName(item.metadata, i.name);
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
    const { ogham, skillRanks, ...profile } = i.profile ?? {};
    const gear: Record<string, unknown> = {
        v: 1,
        capturedAt: localIso(i.now),
        mogugi: i.version,
    };
    if (i.name && !i.hideName) gear.name = i.name;
    gear.panel = i.panel;
    gear.profile = i.profile && profile;
    gear.items = i.equipment.map(e => gearItem(e, i));
    if (i.farm?.recorded) gear.farm = i.farm.items.map(f => ({ facility: f.facilityId, text: f.metadata }));
    if (ogham) gear.ogham = ogham;
    // Totems arrive with the snapshot, so without a profile they are unread.
    if (i.profile) gear.totems = i.totems.map(e => gearItem(e, i));
    if (skillRanks) gear.skillRanks = skillRanks;
    return gear;
}

export async function encodeGear(i: GearInput): Promise<string> {
    return GEAR_PREFIX + await deflateToBase64Url(JSON.stringify(buildGear(i)));
}
