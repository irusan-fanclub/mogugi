/// <reference types="node" />
// The vendored calculator: unchanged since the sync, and in step with this app's columns.
import { describe, it, expect } from 'vitest';
import { inflateRawSync } from 'node:zlib';
import { GEAR_COLUMNS } from '@/lib/gearStats';
import { buildGearData } from './data.js';
import { STATS } from './info.js';
import { normalizeGear } from './normalize.js';
import { sourceTable } from './total.js';
import source from './SOURCE.json';

const raw = import.meta.glob<string>(['./*.js', './fixture/*'], { query: '?raw', import: 'default', eager: true });

async function sha256(text: string): Promise<string> {
    const bytes = new TextEncoder().encode(text.replace(/\r\n/g, '\n'));
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}

/** The code after its prefix is base64url(deflate-raw(JSON)); codec.js is not vendored. */
function decode(code: string): object {
    const bytes = Buffer.from(code.trim().replace('mogugi-gear:1:', ''), 'base64url');
    return JSON.parse(inflateRawSync(bytes).toString('utf8'));
}

describe('vendored gear modules', () => {
    it('match the hashes in SOURCE.json', async () => {
        const actual: Record<string, string> = {};
        for (const [file, text] of Object.entries(raw)) actual[file.slice(2)] = await sha256(text);
        expect(actual).toEqual(source.files);
    });

    it('have the stat columns of the gear tab, in the same order', () => {
        expect(STATS.map(s => s.key)).toEqual(GEAR_COLUMNS.map(c => c.key));
    });

    it('give the agreed totals for the shared character', () => {
        const gear = normalizeGear(decode(raw['./fixture/code.txt']!));
        const data = buildGearData(JSON.parse(raw['./fixture/tables.json']!));
        const expected = JSON.parse(raw['./fixture/expected.json']!);
        for (const weaponSet of ['I', 'II'] as const) {
            const { totals } = sourceTable(gear, data, { weaponSet });
            const values = Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, v.value]));
            expect(values, weaponSet).toEqual(expected[weaponSet]);
        }
    });
});
