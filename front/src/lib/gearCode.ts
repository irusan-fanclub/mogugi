// gearCode.ts — the character's raw gear as a copyable `mogugi-gear:1:` code (pure; no Vue).
import type { extraSetItem, magicCircle, ownerCondition, ownerEquipmentItem, ownerExtraSet, ownerExtraSets, ownerMagicCircles, ownerPanel, ownerProfile } from '@/protocols';
import type { FarmRecord } from './characterInfo';
import { CONDITION_KEYS, EXTRA_ITEM_UNUSED, FARM_KEYS, META_RULE, trimItemMeta, trimMeta } from '@/vendor/gear/keys.js';
import { packRanks } from '@/vendor/gear/ranks.js';
import { SWITCHED } from '@/vendor/gear/stardust.js';
import { deflateToBase64Url } from './deflateText';

export const GEAR_PREFIX = 'mogugi-gear:1:';

const GEAR_PAGE = 'https://mabinogi.moguforge.com/gear/';
/** Windows opens a link through a command line of at most 32,767 characters; 32,000 arrived whole in Chrome. */
export const LONG_CODE = 30_000;

/** The code goes behind the #, which a browser does not send to the server: it tells much of a character. */
export const gearPageUrl = (code: string) => `${GEAR_PAGE}#${code}`;

export interface GearInput {
    name: string;
    panel: ownerPanel | null;
    profile: ownerProfile | null;
    equipment: ownerEquipmentItem[];
    totems: ownerEquipmentItem[] | null;
    magicCircles: ownerMagicCircles | null;
    farm: FarmRecord | null;
    conditions: ownerCondition[] | null;
    extraSets?: ownerExtraSets | null;
    /** Numbers of the extra sets the player leaves out. */
    skippedSets?: number[];
    version: string;
    now: Date;
}

/** Percent a usable stardust shape adds to the support damage, only the highest counts: support_damage in OptionWeapon.xml. */
const SHAPE_SUPPORT_DAMAGE: Record<number, number> = { 28: 10 };

const STARDUST_POCKET = 54;

export interface GearStardust {
    grade: number;
    /** Of the open support effects, starting at effect 1. */
    levels: number[];
    supportDamage: number;
    /** The open effects of SWITCHED that are switched on; absent when that was not read. */
    enabled?: number[];
}

const UNUSED_ITEM_FIELDS = ['storage', 'container', 'x', 'y', 'colors', 'pocket'] as const;

/** What metadata goes in is up to the vendored keys.js: no names, no entity ids. */
function gearItem({ pocket, item }: ownerEquipmentItem) {
    return { pocket, item: itemFields(item, UNUSED_ITEM_FIELDS) };
}

function itemFields(item: ownerEquipmentItem['item'], unused: readonly string[]) {
    const out: Record<string, unknown> = { ...item };
    for (const field of unused) delete out[field];
    const metadata = trimItemMeta(item.metadata ?? '');
    if (metadata) out.metadata = metadata;
    else delete out.metadata;
    return out;
}

/** The item lists the effects that are switched off, as `1,5`; without the key all are on. */
function enabledEffects(equipment: ownerEquipmentItem[], open: number): number[] | undefined {
    const item = equipment.find(e => e.pocket === STARDUST_POCKET)?.item;
    if (!item) return undefined;
    const off = /(?:^|;)IMOWCTS:s:([^;]*)/.exec(item.metadata ?? '')?.[1] ?? '';
    if (!/^[\d,]*$/.test(off)) return undefined;
    const ids = off.split(',').filter(Boolean).map(Number);
    return SWITCHED.filter(id => id <= open && !ids.includes(id));
}

/** Of the shapes only the bonus, not which ones the character has. Null when unread. */
export function gearStardust(stardust: ownerProfile['stardust'], equipment: ownerEquipmentItem[]): GearStardust | null {
    if (!stardust) return null;
    const { grade, levels, shapes } = stardust;
    const enabled = enabledEffects(equipment, levels.length);
    return {
        grade, levels, supportDamage: Math.max(0, ...shapes.map(s => SHAPE_SUPPORT_DAMAGE[s] ?? 0)),
        ...(enabled && { enabled }),
    };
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

/** Unix seconds as local time, to the minute. */
export const minuteOf = (at: number) => localIso(new Date(at * 1000)).slice(0, 16).replace('T', ' ');

function localIso(d: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    const offset = -d.getTimezoneOffset();
    const abs = Math.abs(offset);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
        + `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
        + `${offset < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** Ticks alone do not count: a set that was never used has them too. */
const isFilled = (s: ownerExtraSet) =>
    s.items.length > 0 || !!s.echoStones?.length || Object.keys(s.titles ?? {}).length > 0;

/** The sets a player can leave out. The one in use stays: it holds the own gear. */
export const optionalSets = (extra: ownerExtraSets | null | undefined) =>
    (extra?.sets ?? []).filter(s => isFilled(s) && s.index !== extra!.active);

/** The format is described in the vendored keys.js. */
function gearExtraSets(extra: ownerExtraSets, skipped: number[], egoWeapons: ownerProfile['egoWeapons']) {
    const chosen = optionalSets(extra).filter(s => !skipped.includes(s.index));
    const cells = (items: extraSetItem[]) =>
        items.map(({ slot, item }) => ({ slot, item: itemFields(item, [...UNUSED_ITEM_FIELDS, ...EXTRA_ITEM_UNUSED]) }));
    const sets = extra.sets.filter(s => s.index === extra.active || chosen.includes(s)).map(({ index, swap, items, titles, echoSwap, echoStones }) => {
        const egos = items.flatMap(({ slot, eid }) => (egoWeapons ?? [])
            .filter(w => w.eid === eid)
            .map(({ type, options }) => ({ slot, type, options })));
        return {
            index,
            ...(swap !== undefined && { swap }),
            items: cells(items),
            ...(egos.length && { egoWeapons: egos }),
            ...(titles && { titles }),
            ...(echoSwap !== undefined && { echoSwap }),
            ...(echoStones && { echoStones: cells(echoStones) }),
        };
    });
    return { ...(extra.active !== null && { active: extra.active }), ...(extra.ownTitles && { ownTitles: extra.ownTitles }), sets };
}

/** A field is left out when it was never read; empty means read and none. */
export function buildGear(i: GearInput): Record<string, unknown> {
    const { ogham, skillRanks, egoWeapons, blessing, stardust, ...profile } = i.profile ?? {};
    const gear: Record<string, unknown> = {
        v: 1,
        capturedAt: localIso(i.now),
        mogugi: i.version,
        metaRule: META_RULE,
    };
    if (i.name) gear.name = i.name;
    gear.panel = i.panel;
    gear.profile = i.profile && profile;
    gear.items = i.equipment.map(gearItem);
    if (i.farm?.recorded) gear.farm = i.farm.items.map(f => ({ facility: f.facilityId, text: trimMeta(f.metadata, FARM_KEYS) }));
    if (ogham) gear.ogham = ogham;
    // Totems arrive with the snapshot, so without a profile they are unread.
    if (i.profile && i.totems) gear.totems = i.totems.map(gearItem);
    if (i.profile && i.magicCircles) gear.magicCircles = gearMagicCircles(i.magicCircles);
    if (skillRanks) gear.skillRanks = packRanks(skillRanks);
    // Matched here, not in the backend, so that moved gear keeps its weapon.
    if (egoWeapons) {
        gear.egoWeapons = i.equipment.flatMap(({ pocket, eid }) => egoWeapons
            .filter(w => w.eid === eid)
            .map(({ type, options }) => ({ pocket, type, options })));
    }
    if (i.extraSets?.sets.length) gear.extraSets = gearExtraSets(i.extraSets, i.skippedSets ?? [], egoWeapons ?? null);
    if (blessing != null) gear.blessing = blessing;
    if (stardust) gear.stardust = gearStardust(stardust, i.equipment);
    if (i.conditions) gear.conditions = i.conditions.map(gearCondition);
    return gear;
}

export async function encodeGear(i: GearInput): Promise<string> {
    return GEAR_PREFIX + await deflateToBase64Url(JSON.stringify(buildGear(i)));
}
