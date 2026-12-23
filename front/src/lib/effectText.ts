// Splits an effect text into its name and its number, for a line of the detail (pure).

export interface EffectLine { label: string; value: string }

const NUMBER = String.raw`[+-]?\d[\d.]*(?: ?(?:%|秒|公尺|度|m))?`;
const LAST = new RegExp(`^(.*[^\\d.+\\- ]) *(${NUMBER})$`);
const BEFORE_VERB = new RegExp(`^(.+?) (${NUMBER}) ?(增加|減少|反射|恢復)$`);

/** Null for a sentence without one number to set apart; it is best shown whole. */
export function splitEffect(text: string): EffectLine | null {
    const verb = BEFORE_VERB.exec(text);
    if (verb && !/\d.*, /.test(text)) return { label: verb[1]! + verb[3]!, value: verb[2]! };
    const last = LAST.exec(text);
    return last && { label: last[1]!, value: last[2]! };
}
