import type { eventGameMessage } from '../protocols';

export type ChatGroup = 'chat' | 'broadcast' | 'announce' | 'system' | 'combat' | 'other';
export interface ChatKind {
    id: string; group: ChatGroup; label: string; opcode?: string; type?: string;
    /** More opcode/type pairs that also map to this kind (the game sends 全服公告 twice). */
    alt?: Array<{ opcode: string; type: string }>;
    senders?: Array<'server' | 'self' | 'player' | 'npc'>; defaultVisible: boolean; unsupported?: boolean;
}

export const CHAT_GROUPS: Array<{ id: ChatGroup; label: string }> = [
    { id: 'chat', label: '聊天' },
    { id: 'broadcast', label: '廣播' },
    { id: 'announce', label: '公告' },
    { id: 'system', label: '系統' },
    { id: 'combat', label: '戰鬥' },
    { id: 'other', label: '其他' },
];

const k = (id: string, group: ChatGroup, label: string, opcode: string, type: string, defaultVisible: boolean,
    senders?: ChatKind['senders']): ChatKind => ({ id, group, label, opcode, type, senders, defaultVisible });

export const CHAT_KINDS: ChatKind[] = [
    k('chat.normal', 'chat', '一般', '526C', '*/-', true, ['player', 'self']),
    k('chat.whisper', 'chat', '密語', '5276', '-', true),
    k('chat.party', 'chat', '隊伍', '8EA8', '-', true),
    { id: 'chat.guild', group: 'chat', label: '公會', defaultVisible: true, unsupported: true },
    { id: 'chat.family', group: 'chat', label: '家庭', defaultVisible: true, unsupported: true },
    k('chat.npc', 'chat', 'NPC與怪物', '526C', '*/-', false, ['npc']),
    k('bc.player1', 'broadcast', '玩家廣播1', '526C', '<ALL_CHANNELS>/11', true),
    k('bc.player2', 'broadcast', '玩家廣播2', '526D', '13', true),
    k('bc.shop', 'broadcast', '個人商店', '526C', '<PERSONALSHOP>/7', true),
    { ...k('ann.server', 'announce', '全服公告', '526C', '<ALL_CHANNELS>/8', true), alt: [{ opcode: '526D', type: '2' }] },
    k('ann.fieldBoss1', 'announce', '野外Boss1', '526D', '14', false),
    k('ann.fieldBoss2', 'announce', '野外Boss2', '526D', '1', false, ['server']),
    k('ann.event', 'announce', '活動預告', '526D', '8', false),
    k('ann.world', 'announce', '世界事件', '526D', '6', false),
    k('ann.region', 'announce', '區域事件', '526D', '3', false, ['server']),
    k('sys.msg1', 'system', '系統訊息1', '526C', '<SYSTEM>/1', false),
    k('sys.msg2', 'system', '系統訊息2', '5287', '<SYSTEM>', false),
    k('sys.trade', 'system', '交易', '526C', '<TRADE>/1', false),
    k('sys.livingExp', 'system', '生產經驗值', '526C', '<LIVING>/1', false),
    k('sys.skillExp', 'system', '探險經驗值', '526C', '<SKILL>/10', false),
    k('sys.subskill1', 'system', '生活技能1', '526C', '<SUBSKILL>/1', false),
    k('sys.subskill2', 'system', '生活技能2', '526D', '5', false),
    k('combat.exp', 'combat', '戰鬥經驗值', '526C', '<COMBAT>/10', false),
    k('combat.effect', 'combat', '效果與提示', '526D', '4', false),
    k('combat.combo', 'combat', '連續技獎勵', '526D', '10', false),
    k('combat.mission', 'combat', '副本任務', '526D', '1', false, ['self']),
    k('combat.hint', 'combat', '副本提示', '526D', '3', false, ['self']),
    k('combat.screen', 'combat', '副本畫面資訊', '526D', '11', false),
    { id: 'other.unknown', group: 'other', label: '未知', defaultVisible: true },
];

const UNKNOWN = CHAT_KINDS[CHAT_KINDS.length - 1];
const byId = new Map(CHAT_KINDS.map(x => [x.id, x]));

export function kindById(id: string): ChatKind | undefined { return byId.get(id); }

export function classify(e: eventGameMessage): ChatKind {
    for (const kind of CHAT_KINDS) {
        if (kind.unsupported || !kind.opcode) continue;
        const hit = (kind.opcode === e.Opcode && kind.type === e.Type)
            || !!kind.alt?.some(a => a.opcode === e.Opcode && a.type === e.Type);
        if (!hit) continue;
        if (kind.senders && !(kind.senders as string[]).includes(e.SenderKind)) continue;
        return kind;
    }
    return UNKNOWN;
}

/** Only the user's overrides; a missing id uses the kind's default. */
export type KindVisibility = Record<string, boolean>;

export function isKindVisible(id: string, v: KindVisibility): boolean {
    if (id in v) return v[id];
    return byId.get(id)?.defaultVisible ?? true;
}
