import { describe, expect, it } from 'vitest';
import { splitEffect } from './effectText';

const split = (text: string) => { const s = splitEffect(text); return s && [s.label, s.value]; };

describe('splitEffect', () => {
    it('sets the number at the end apart, with its unit', () => {
        expect(split('第一幕 : 偶然的衝突傷害值倍率增加 40%')).toEqual(['第一幕 : 偶然的衝突傷害值倍率增加', '40%']);
        expect(split('火焰噴射攻擊角度增加 1度')).toEqual(['火焰噴射攻擊角度增加', '1度']);
        expect(split('水炮最大傷害值增加  0.9')).toEqual(['水炮最大傷害值增加', '0.9']);
        expect(split('追逐者冷卻時間減少 30 秒')).toEqual(['追逐者冷卻時間減少', '30 秒']);
        expect(split('冷卻時間 40秒')).toEqual(['冷卻時間', '40秒']);
    });
    it('puts a verb behind the number back to the name', () => {
        expect(split('被擊傷害 35% 減少')).toEqual(['被擊傷害減少', '35%']);
        expect(split('2秒期間籠罩發動機率 1.2% 增加')).toEqual(['2秒期間籠罩發動機率增加', '1.2%']);
    });
    it('leaves sentences whole', () => {
        for (const text of ['使用單一攻擊技能時, 以一定機率發動支援攻擊', '最終攻擊時100%額外傷害', '3公尺反擊',
            '讓半徑3m範圍內的敵人移動速度 1% 減少, 每秒 20 傷害']) expect(split(text)).toBeNull();
    });
});
