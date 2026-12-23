// gearCode.ts — the character's raw gear as a copyable `mogugi-gear:1:` code (pure; no Vue).
import type { magicCircle, ownerCondition, ownerEquipmentItem, ownerMagicCircles, ownerPanel, ownerProfile } from '@/protocols';
import type { FarmRecord } from './characterInfo';
import { CONDITION_KEYS, FARM_KEYS, ITEM_KEYS, TOTEM_KEYS, trimMeta } from '@/vendor/gear/keys.js';
import { packRanks } from '@/vendor/gear/ranks.js';
import { deflateToBase64Url } from './deflateText';

export const GEAR_PREFIX = 'mogugi-gear:1:';

export interface GearInput {
    name: string;
    panel: ownerPanel | null;
    profile: ownerProfile | null;
    equipment: ownerEquipmentItem[];
    totems: ownerEquipmentItem[] | null;
    magicCircles: ownerMagicCircles | null;
    farm: FarmRecord | null;
    conditions: ownerCondition[] | null;
    version: string;
    now: Date;
}

/** Percent a usable stardust shape adds to the support damage, only the highest counts: support_damage in OptionWeapon.xml. */
const SHAPE_SUPPORT_DAMAGE: Record<number, number> = { 28: 10 };

const UNUSED_ITEM_FIELDS = ['storage', 'container', 'x', 'y', 'colors', 'pocket'] as const;

/** Only the metadata keys the calculator lists go into a code, so nothing unforeseen of a character is shared. */
function gearItem({ pocket, item }: ownerEquipmentItem, keys: RegExp) {
    const out: Record<string, unknown> = { ...item };
    for (const field of UNUSED_ITEM_FIELDS) delete out[field];
    const metadata = trimMeta(item.metadata ?? '', keys);
    if (metadata) out.metadata = metadata;
    else delete out.metadata;
    return { pocket, item: out };
}

/** Most conditions are only looked up by id. */
function gearCondition({ id, params }: ownerCondition) {
    const keys = CONDITION_KEYS[id];
    return { id, params: keys ? trimMeta(params, keys) : '' };
}

/** The game does not send later changes of the sets, so they carry the time of the login. */
export function gearMagicCircles({ at, sets }: ownerMagicCircles) {
    const cell = (c: magicCircle | null) => c && { ability: c.ability, level: c.level };
    return { setsAt: localIso(new Date(at * 1000)), sets: sets.map(set => set.map(cell)) };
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
    const { ogham, skillRanks, egoWeapons, blessing, stardust, ...profile } = i.profile ?? {};
    const gear: Record<string, unknown> = {
        v: 1,
        capturedAt: localIso(i.now),
        mogugi: i.version,
    };
    if (i.name) gear.name = i.name;
    gear.panel = i.panel;
    gear.profile = i.profile && profile;
    gear.items = i.equipment.map(e => gearItem(e, ITEM_KEYS));
    if (i.farm?.recorded) gear.farm = i.farm.items.map(f => ({ facility: f.facilityId, text: trimMeta(f.metadata, FARM_KEYS) }));
    if (ogham) gear.ogham = ogham;
    // Totems arrive with the snapshot, so without a profile they are unread.
    if (i.profile && i.totems) gear.totems = i.totems.map(e => gearItem(e, TOTEM_KEYS));
    if (i.profile && i.magicCircles) gear.magicCircles = gearMagicCircles(i.magicCircles);
    if (skillRanks) gear.skillRanks = packRanks(skillRanks);
    // Matched here, not in the backend, so that moved gear keeps its weapon.
    if (egoWeapons) {
        gear.egoWeapons = i.equipment.flatMap(({ pocket, eid }) => egoWeapons
            .filter(w => w.eid === eid)
            .map(({ type, options }) => ({ pocket, type, options })));
    }
    if (blessing != null) gear.blessing = blessing;
    // Of the shapes only the bonus, not which ones the character has.
    if (stardust) {
        gear.stardust = {
            grade: stardust.grade, levels: stardust.levels,
            supportDamage: Math.max(0, ...stardust.shapes.map(s => SHAPE_SUPPORT_DAMAGE[s] ?? 0)),
        };
    }
    if (i.conditions) gear.conditions = i.conditions.map(gearCondition);
    return gear;
}

export async function encodeGear(i: GearInput): Promise<string> {
    return GEAR_PREFIX + await deflateToBase64Url(JSON.stringify(buildGear(i)));
}
