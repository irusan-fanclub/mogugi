// itemTooltip: 純函式（無框架、無反應式依賴）組出遊戲風 tooltip 的領域邏輯。
// buildTip / displayName 皆以 deps 物件注入所需的名稱對照表與 helper，
// 由 itemIndex.vue 傳入反應式 map 的 .value。
import { parseItemMetadata, type Holder, type IndexEnchantEffect, type IndexMetalware } from './itemIndex';
import type { EnchantInfo, ItemUpgrade, ManualForm, MetalwareAbility } from '@/store';
import { MAGIC_CIRCLE_ABILITIES } from './magicCircleAbilities.gen';

// 賦予等級 → 遊戲位階字母（level 1=F … 6=A, 7=9, 8=8 …15=1）。
const RANKS = ['F', 'E', 'D', 'C', 'B', 'A', '9', '8', '7', '6', '5', '4', '3', '2', '1'];

// 遺物效果碼 → 顯示名（kind-11；逐項與遊戲 tooltip 對照）。
// This table is known unreliable (same code may map to different effects);
// used only as fallback when IMROM is missing/unknown.
const RELIC_EFFECT_NAMES: Record<number, string> = {
    2558: '死亡準星傷害',
};

// formatRelicEffect: the relic's true effect comes from metadata IMROM
// (optionset id); "{0}" scales by unit ("秒" suffix / 1000, else direct).
// Returns null if IMROM/lookup/{0} is missing (caller falls back to legacy).
export function formatRelicEffect(
    imrom: number | undefined,
    value: number | undefined,
    enchantInfoMap: Record<number, EnchantInfo>,
): string | null {
    if (!imrom || value === undefined) return null;
    const desc = enchantInfoMap[imrom]?.desc;
    if (!desc) return null;
    const idx = desc.indexOf('{0}');
    if (idx < 0) return null;
    const scaled = desc[idx + 3] === '秒' ? value / 1000 : value;
    return desc.replace('{0}', `${scaled}`).replaceAll('\\n', '\n');
}

// formatMagicCircleAbility: MAGIC_CIRCLE_ABILITIES template text has "[*N]"
// tokens (N x circle level) and a trailing "(*N等級)" explainer to drop.
// Returns null when the ability id is unknown (not in the generated table).
export function formatMagicCircleAbility(id: number, level: number): string | null {
    const template = MAGIC_CIRCLE_ABILITIES[id];
    if (!template) return null;
    const substituted = template.replace(/\[\*(\d+(?:\.\d+)?)\]/g, (_, n) => {
        const v = Math.round(Number(n) * level * 10000) / 10000;
        return `${v}`;
    });
    return substituted.replace(/\s*\(\*\d+(?:\.\d+)?等級\)\s*$/, '');
}

// Boilerplate prefix common to every magic-circle ability text; stripped
// only for the compact 效果 column (tooltip keeps the full sentence).
const MAGIC_CIRCLE_PREFIX = '在地面設置瑪奇魔法陣, 讓半徑3m範圍內的';

// effectColumnText: one-line 效果 column summary — relic effect (IMROM-based,
// used as-is) or magic-circle ability (boilerplate prefix stripped);
// '' for items with neither (or an unresolved IMROM/MCAID).
export function effectColumnText(h: Holder, enchantInfoMap: Record<number, EnchantInfo>): string {
    const meta = parseItemMetadata(h.metadata);

    const imrom = Number(meta.IMROM) || undefined;
    const relic = formatRelicEffect(imrom, h.relicEffects?.[0]?.value, enchantInfoMap);
    if (relic) return relic;

    const mcaid = Number(meta.MCAID) || undefined;
    if (mcaid) {
        const mcelv = Number(meta.MCELV) || 0;
        const line = formatMagicCircleAbility(mcaid, mcelv);
        if (line) {
            return line.startsWith(MAGIC_CIRCLE_PREFIX) ? line.slice(MAGIC_CIRCLE_PREFIX.length) : line;
        }
    }
    return '';
}

// 效果行參數碼 → 顯示名（由 OptionList SetParamOnEquip 逐行對照驗證）。
const PARAM_NAMES: Record<number, string> = {
    1: '最大生命值', 3: '最大魔法值', 16: '最大傷害', 19: '暴擊率',
    20: '保護', 22: '平衡性', 53: '魔法攻擊力', 54: '魔法保護', 178: '人偶最大傷害',
};

// 裝備等級（大師）加成類型：IMRBT=類型（4=衣物 最大生命力、6=武器 額外傷害值，
// 皆已對照遊戲 tooltip 驗證）。
const IMRB_TYPES: Record<string, string> = { 4: '最大生命力增加', 6: '額外傷害值增加' };

// 遺物欄位（系統 pocket）範圍：32-35。
export const RELIC_POCKET_MIN = 32;
export const RELIC_POCKET_MAX = 35;
export function isRelicPocket(pocket?: number): boolean {
    return pocket !== undefined && pocket >= RELIC_POCKET_MIN && pocket <= RELIC_POCKET_MAX;
}

// 已確認的系統 pocket 名稱（無對應包包物品，靠實測命名）。
// Pocket id -> tab name, after iruneko knowledge/itemrecord/pocket-id.csv.
// Sub-bag contents (100-299) are named by their bag item instead.
const POCKET_NAMES: Record<number, string> = {
    1: '游標／手上', 2: '普通物品欄', 3: '外觀－臉型', 4: '外觀－髮型',
    5: '主裝備－衣服', 6: '主裝備－手部', 7: '主裝備－腳部', 8: '主裝備－頭部', 9: '主裝備－長袍',
    10: '主裝備－主手', 11: '主裝備－背後主手', 12: '主裝備－用途未定', 13: '主裝備－背後副手', 14: '主裝備－副手',
    16: '主裝備－左邊飾品', 17: '主裝備－右邊飾品',
    23: '任務欄', 24: '失物招領中心', 31: '塔拉拍賣得標存放處',
    32: '遺物欄位1', 33: '遺物欄位2', 34: '遺物欄位3', 35: '遺物欄位4',
    41: '連續技能卡存放處',
    43: '時裝欄－身體', 44: '時裝欄－手部', 45: '時裝欄－腳部', 46: '時裝欄－頭部', 47: '時裝欄－長袍', 48: '時裝欄－臉部裝飾',
    49: '專用物品欄', 51: '威光欄位', 53: 'VIP物品欄', 54: '星塵欄位', 56: '釣魚桶',
    61: '點數物品欄', 62: '回音石欄位1', 63: '回音石欄位2', 64: '回音石欄位3', 65: '貨幣保管箱',
    66: '地下城物品裝備欄', 72: '擴張物品欄', 81: '農場石存放處', 83: '拍賣品', 85: '恢復物品欄', 88: '月光島倉庫',
    90: '時裝欄－尾巴', 91: '時裝欄－左邊飾品', 92: '時裝欄－右邊飾品',
    307: '塔爾汀農場倉庫', 3000: '迅速切換裝備工具欄',
};

// 額外裝備欄 a-t: 20 sets x 9 slots from pocket 2000 (2000 = a－衣服).
const EXTRA_SET_SLOTS = ['衣服', '手部', '腳部', '頭部', '長袍', '主手', '副手', '左邊飾品', '右邊飾品'];
const EXTRA_SET_FIRST = 2000, EXTRA_SET_COUNT = 20;

export function pocketName(pocket: number): string | undefined {
    const i = pocket - EXTRA_SET_FIRST;
    if (i >= 0 && i < EXTRA_SET_COUNT * EXTRA_SET_SLOTS.length) {
        const set = String.fromCharCode(97 + Math.floor(i / EXTRA_SET_SLOTS.length));
        return `額外裝備欄${set}－${EXTRA_SET_SLOTS[i % EXTRA_SET_SLOTS.length]}`;
    }
    return POCKET_NAMES[pocket];
}

// TooltipDeps：buildTip / displayName 所需的名稱對照表與 helper（純值，非反應式）。
export interface TooltipDeps {
    enchantNameMap: Record<number, string>;
    enchantInfoMap: Record<number, EnchantInfo>;
    metalwareMap: Record<number, MetalwareAbility>;
    manualFormMap: Record<number, ManualForm>;
    itemUpgradeMap: Record<number, ItemUpgrade>;
    itemDescMap: Record<number, string>;
    // itemName: item id → 純名稱（已去掉結尾 id）。
    itemName: (id: number) => string;
}

interface TipEnchant { slot: string; name: string; rank: string | null; desc: string | null }
interface TipMetalware { name: string; level: number; max: number; value: string | null }
export interface Tip {
    props: string[];
    imprint: string | null;
    enchants: TipEnchant[];
    bless: string[];
    relic: string[];
    relicDesc: string | null;
    magicCircle: string[];
    upgrades: string[];
    special: string | null;
    energy: string | null;
    metalware: TipMetalware[];
    colorGroups: { label: string; colors: string[] }[];
}

// Old-style metalware (id 0) of code 155 is keyed by skill * 100 + var.
export function metalwareAbility(
    m: IndexMetalware, map: Record<number, MetalwareAbility>,
): MetalwareAbility | undefined {
    if (m.id) return map[m.id];
    return m.code === 155 ? map[m.skill! * 100 + m.var!] : undefined;
}

export const metalwareName = (m: IndexMetalware, a?: MetalwareAbility): string =>
    a?.name ?? (m.id ? `#${m.id}` : '未知細工');

// displayName: 仿遊戲命名——
//   卷軸/魔法粉（給予賦予）：「魔力賦予卷軸 - 生命」（物品名 - 賦予名）
//   裝備（已附加賦予）：「辛勤的 杜克獵人手套」（賦予名前置，接頭 接尾 物品名）
export function displayName(h: Holder, deps: TooltipDeps): string {
    // 衣服樣本/設計圖：FORMID 直接對到完整名「衣服樣本 - X」。
    const formId = Number(parseItemMetadata(h.metadata).FORMID);
    if (formId) {
        const mf = deps.manualFormMap[formId];
        if (mf) return mf.name;
    }
    const label = (id: number) => deps.enchantNameMap[id] ?? `${id}`;
    const parts: string[] = [];
    if (h.enchantPrefix) parts.push(label(h.enchantPrefix));
    if (h.enchantSuffix) parts.push(label(h.enchantSuffix));
    const base = deps.itemName(h.id);
    if (!parts.length) return base;
    return /卷軸|魔法粉/.test(base)
        ? `${base} - ${parts.join(' - ')}`
        : `${parts.join(' ')} ${base}`;
}

// buildTip: 組出遊戲風格 tooltip 的各區塊；全空回 null（不掛 tooltip）。
export function buildTip(h: Holder, deps: TooltipDeps): Tip | null {
    const meta = parseItemMetadata(h.metadata);

    const props: string[] = [];
    if (h.attackMax) props.push(`攻擊 ${h.attackMin ?? 0}~${h.attackMax}`);
    if (h.injuryMax) props.push(`負傷率 ${h.injuryMin ?? 0}~${h.injuryMax}%`);
    if (h.critical) props.push(`暴擊率 ${h.critical}%`);
    if (h.balance) props.push(`平衡性 ${h.balance}%`);
    if (h.defense) props.push(`防禦力 ${h.defense}`);
    if (h.protection) props.push(`保護 ${h.protection}`);
    if (meta.MDEF) props.push(`魔法防禦力 ${meta.MDEF}`);
    if (meta.MPROT) props.push(`魔法保護 ${meta.MPROT}`);
    if (h.durabilityMax) {
        // 衣服樣本/設計圖的「耐久」欄位其實是剩餘使用次數。
        props.push(meta.FORMID
            ? `剩餘使用次數 ${Math.floor((h.durability ?? 0) / 1000)}`
            : `耐久度 ${Math.floor((h.durability ?? 0) / 1000)}/${Math.floor(h.durabilityMax / 1000)}`);
    }
    if (meta.OWNER) props.push(`${meta.OWNER} 專用物品`);
    if (meta.SICID) props.push(`外型變更道具：${deps.itemName(Number(meta.SICID))}`);

    // 裝備等級（大師）加成：IMRBT=類型、IMRBV=實際 %。
    const imprint = meta.IMRBV
        ? `${IMRB_TYPES[meta.IMRBT] ?? '裝備等級加成'} ${meta.IMRBV}%`
        : null;

    const enchants: TipEnchant[] = [];
    const pushEnchant = (slot: string, id?: number) => {
        if (!id) return;
        const info = deps.enchantInfoMap[id];
        enchants.push({
            slot,
            name: info?.name ?? `${id}`,
            rank: info?.level ? (RANKS[info.level - 1] ?? `${info.level}`) : null,
            // 描述含字面兩字元 "\n"（XML 逸出），轉真換行由 CSS pre-line 呈現。
            desc: info?.desc ? info.desc.replaceAll('\\n', '\n') : null,
        });
    };
    pushEnchant('接頭', h.enchantPrefix);
    pushEnchant('接尾', h.enchantSuffix);

    // 賦予效果的逐件實際值（kind-0=接頭 / kind-1=接尾）：依槽內嵌到該槽
    // 效果文字的範圍處，仿遊戲「最大傷害 55 增加(50~55)」。
    // 有範圍的效果行（如 +(50~55)）才有浮動值可嵌；固定值行（保護+3）
    // 的實際值與文字相同，不另顯示。範圍行以「值落在範圍內」配對。
    const inline = (slot: string, effects?: IndexEnchantEffect[]) => {
        const e = enchants.find(x => x.slot === slot);
        const queue = (effects ?? []).map(r => r.value);
        if (!e?.desc || !queue.length) return;
        e.desc = e.desc.replace(/\d+(?:\.\d+)?\s*~\s*\d+(?:\.\d+)?/g, m => {
            const [lo, hi] = m.split('~').map(Number);
            const i = queue.findIndex(v => v >= lo && v <= hi);
            return i >= 0 ? `${queue.splice(i, 1)[0]} (${m})` : m;
        });
    };
    inline('接頭', h.prefixEffects);
    inline('接尾', h.suffixEffects);

    // 聖水（祝福）效果。
    const bless = (h.blessEffects ?? []).map(e =>
        `${PARAM_NAMES[e.code] ?? `#${e.code}`} ${e.value > 0 ? '+' : ''}${e.value}`);

    // Relic effect: true identity is metadata IMROM (kind-11 code is unreliable).
    // Value uses relicEffects[0]; fallback to legacy code-based line if unresolved.
    const imrom = Number(meta.IMROM) || undefined;
    const relicByImrom = formatRelicEffect(imrom, h.relicEffects?.[0]?.value, deps.enchantInfoMap);
    const relic = relicByImrom
        ? [relicByImrom]
        : (h.relicEffects ?? []).map(e => `${RELIC_EFFECT_NAMES[e.code] ?? `效果#${e.code}`} 增加${e.value}%`);
    const relicDesc = isRelicPocket(h.pocket) && deps.itemDescMap[h.id]
        ? deps.itemDescMap[h.id].replaceAll('\\n', '\n') : null;

    // Magic-circle ability: MCAID=ability id, MCELV=circle level.
    // IMDN is the AUTHOR name, not the circle name - deliberately not shown.
    const mcaid = Number(meta.MCAID) || undefined;
    const magicCircle: string[] = [];
    if (mcaid) {
        const mcelv = Number(meta.MCELV) || 0;
        const line = formatMagicCircleAbility(mcaid, mcelv);
        if (line) magicCircle.push(line);
    }

    // 改造（UPR1..n）："upgrade_id,effect_id,v1,v2,..." → 名稱＋該次數值。
    const upgrades: string[] = [];
    for (let i = 1; i <= 9; i++) {
        const raw = meta[`UPR${i}`];
        if (!raw) continue;
        const f = raw.split(',');
        const upId = Number(f[0]);
        const vals = f.slice(2).map(v => (Number(v) > 0 ? `+${v}` : v)).join(', ');
        upgrades.push(`${deps.itemUpgradeMap[upId]?.name ?? `改造#${upId}`}（${vals}）`);
    }
    // Special upgrade (type 1024 = R, 512 = S, 256 = none): some items have a level but no EHTY/EHLV. Erg is IMEEL/IMEEML.
    const up = h.special ?? { type: Number(meta.EHTY), level: meta.EHLV };
    const special = up.level && up.type !== 256
        ? `特殊改造 ${up.type === 1024 ? 'R' : up.type === 512 ? 'S' : ''} (${up.level}階段)`
        : null;
    const energy = meta.IMEEL
        ? `聚能 等級 ${meta.IMEEL}/${meta.IMEEML ?? '?'}`
        : null;

    // 染色有兩組：Bin80 六色 = 目前顯示的顏色（套用外型時為外型的
    // 顏色）；metadata OIC1..6 = 原始物品顏色（-1 = 未染 = #FFFFFF）。
    const colorGroups: { label: string; colors: string[] }[] = [];
    if (h.colors?.length) {
        colorGroups.push({ label: meta.SICID ? '道具顏色（外型）' : '道具顏色', colors: h.colors });
    }
    const oic: string[] = [];
    for (let i = 1; i <= 6; i++) {
        const raw = meta[`OIC${i}`];
        if (raw === undefined) continue;
        const v = Number(raw);
        oic.push((v >>> 0 & 0xffffff).toString(16).padStart(6, '0'));
    }
    if (meta.SICID && oic.length) {
        colorGroups.push({ label: '道具顏色（原始）', colors: oic });
    }

    // 細緻工匠：顯示值 = (init + (level-1) × per) × standard，
    // IsFloat 補兩位小數，後綴 SubDesc（"m 增加" / "% 增加"）。
    const metalware: TipMetalware[] = (h.metalware ?? []).map(m => {
        const a = metalwareAbility(m, deps.metalwareMap);
        let text: string | null = null;
        if (a) {
            const v = (a.init + (m.level - 1) * a.per) * (a.standard || 1);
            text = `${a.isFloat ? v.toFixed(2) : Math.round(v)} ${a.subDesc}`;
        }
        return {
            name: metalwareName(m, a),
            level: m.level,
            max: a?.max || 20,
            value: text,
        };
    });

    if (!props.length && !enchants.length && !metalware.length && !bless.length
        && !imprint && !upgrades.length && !special && !energy && !relic.length
        && !relicDesc && !colorGroups.length && !magicCircle.length) return null;
    return {
        props, imprint, enchants, bless, relic, relicDesc, magicCircle,
        upgrades, special, energy, metalware, colorGroups,
    };
}
