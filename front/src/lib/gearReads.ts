// gearReads.ts — which records of the character were read, for the steps of the equipment tab (pure; no Vue).
import type { ownerReads, readState } from '@/protocols';
import { codeSets, type GearInput } from './gearCode';
import { unreadSources } from './gearModel';

export type ReadItemId = 'character' | 'extraSets' | 'ticks' | 'circles' | 'farm';

export interface ReadItem {
    id: ReadItemId;
    label: string;
    /** none = read, and the character has nothing; failed = this version cannot read it, so trying again is no use. */
    state: 'read' | 'none' | 'missing' | 'failed';
    text: string;
    /** What the code and the stats go without, by name. */
    lacking: string[];
}

type Input = Pick<GearInput, 'profile' | 'totems' | 'magicCircles' | 'farm' | 'conditions' | 'extraSets'> & { reads: ownerReads | null };

const UNREADABLE = '這一版 mogugi 讀不到';

function timeText(at: number): string {
    const d = new Date(at * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Records of older versions have the data without the states. */
const orData = (state: readState | null | undefined, data: unknown, at = 0): readState | null => state ?? (data ? { at } : null);

export function readItems(i: Input): ReadItem[] {
    const { reads, extraSets, magicCircles, farm } = i;
    const item = (id: ReadItemId, label: string, state: readState | null, none = ''): ReadItem => {
        if (!state) return { id, label, state: 'missing', text: '還沒讀到', lacking: [label] };
        if (state.failed) return { id, label, state: 'failed', text: UNREADABLE, lacking: [label] };
        const when = state.at ? `（${timeText(state.at)}）` : '';
        return { id, label, state: none ? 'none' : 'read', text: `${none || '已讀到'}${when}`, lacking: [] };
    };

    let character = item('character', '角色與裝備', orData(reads?.character, i.profile));
    const unread = unreadSources(i);
    if (character.state === 'read' && unread.length) {
        character = { ...character, state: 'failed', text: `${UNREADABLE}：${unread.join('、')}`, lacking: unread };
    }

    const noSets = codeSets(extraSets).length ? '' : '沒有內容';
    let sets = item('extraSets', '額外裝備欄', orData(reads?.extraSets, extraSets), noSets);
    if (sets.state === 'failed' && !noSets) sets = { ...sets, text: `${UNREADABLE}使用中的組別`, lacking: ['額外裝備欄使用中的組別'] };

    const anyTicks = extraSets?.sets.some(s => s.swap !== undefined);
    const ticks = sets.state === 'none'
        ? item('ticks', '替換勾選', { at: 0 }, '不需要')
        : item('ticks', '替換勾選', orData(reads?.ticks, anyTicks), anyTicks ? '' : '沒有設定');

    const anyCircle = magicCircles?.sets.some(set => set.some(c => c));
    const circles = item('circles', '魔法陣', orData(reads?.circles, magicCircles, magicCircles?.at), anyCircle ? '' : '沒有設定');

    let farmItem = item('farm', '農場物品', orData(reads?.farm, farm?.recorded, farm?.at), farm?.items.length ? '' : '沒有物品');
    if (reads?.farm?.failed && reads.farm.at) {
        farmItem = { ...farmItem, text: `${UNREADABLE}新的紀錄，先用 ${timeText(reads.farm.at)} 的`, lacking: [] };
    }
    return [character, sets, ticks, circles, farmItem];
}
