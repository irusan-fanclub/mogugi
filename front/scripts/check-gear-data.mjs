#!/usr/bin/env node
// Runs gear codes through the gear module twice, on the full upstream sqlite and on the lean one.
// Usage: check-gear-data.mjs <full sqlite> <lean sqlite> <moduleDir> <code file>...
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import Database from 'better-sqlite3';
import { GEAR_TABLES } from './gear-tables.mjs';

const [fullPath, leanPath, moduleDir, ...codeFiles] = process.argv.slice(2);
if (codeFiles.length === 0) {
    console.error('usage: check-gear-data.mjs <full sqlite> <lean sqlite> <moduleDir> <code file>...');
    process.exit(2);
}

const load = file => import(pathToFileURL(path.resolve(moduleDir, file)).href);
const [{ decodeGear }, { TABLES, buildGearData }, { sourceTable }, { buildModel, freshUi }, { detailOf }] =
    await Promise.all(['codec.js', 'data.js', 'total.js', 'view.js', 'detail.js'].map(load));

// The module tells a missing key from null, and the web export drops empty values.
const compact = rows => rows.map(r => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null && v !== '')));

function loadTables(file, queryOf) {
    const db = new Database(file, { readonly: true, fileMustExist: true });
    try {
        return buildGearData(Object.fromEntries(TABLES.map(name => [name, compact(db.prepare(queryOf(name)).all())])));
    } finally {
        db.close();
    }
}

const full = loadTables(fullPath, name => GEAR_TABLES.find(t => t.name === name && ['gear_item_name', 'optionset'].includes(name))?.sql
    ?? `SELECT * FROM ${name}`);
const lean = loadTables(leanPath, name => `SELECT * FROM gd_${name}`);

// Everything the page computes for a code: the source table first, then rates, info and details.
function results(gear, data, weaponSet) {
    const table = sourceTable(gear, data, { weaponSet });
    const { info, rates, auto, command } = buildModel(gear, data, { ...freshUi(), weaponSet });
    const selections = [...(gear.items ?? []).map(e => `p:${e.pocket}`), ...[1, 2, 3, 4, 5].map(n => `ogham:${n}`)];
    const details = selections.map(s => detailOf(s, gear, data, { weaponSet, groups: table.groups }));
    return { table, info, rates, auto, command, details };
}

function differences(a, b, at, out) {
    if (isDeepStrictEqual(a, b)) return out;
    if (a && b && typeof a === 'object' && typeof b === 'object') {
        for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differences(a[k], b[k], `${at}.${k}`, out);
    } else {
        out.push(`${at}: full ${JSON.stringify(a)}, lean ${JSON.stringify(b)}`);
    }
    return out;
}

let failed = false;
for (const file of codeFiles) {
    const decoded = await decodeGear(readFileSync(file, 'utf8'));
    if (!decoded.ok) throw new Error(`${file}: cannot decode (${decoded.error})`);
    for (const weaponSet of ['I', 'II']) {
        const want = results(decoded.gear, full, weaponSet);
        const got = results(decoded.gear, lean, weaponSet);
        const label = `${path.basename(file)} weapon set ${weaponSet}`;
        try {
            assert.deepStrictEqual(got, want);
            console.log(`ok   ${label}`);
        } catch {
            failed = true;
            const lines = differences(want, got, 'result', []);
            console.error(`FAIL ${label}\n${lines.join('\n') || 'same values, different types or order of keys'}`);
        }
    }
}
process.exit(failed ? 1 : 0);
