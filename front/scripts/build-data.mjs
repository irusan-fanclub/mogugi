#!/usr/bin/env node
// Pull mabitsequal SQLite from GitHub release and write bin/gamedata/ (the exe
// serves it from <exe dir>/gamedata): a lean SQLite plus icons.sqlite. Arcana
// icons come from the repo into public/icons/arcana (embedded).
//
// Cached by upstream sha256 + this script's BUILD_VERSION. Skips work when
// outputs are already current.

import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { ENCHANT_NAME_SQL, writeGearTables } from './gear-tables.mjs';

const BUILD_VERSION = 18;

const REGION = 'tw';
const VER = 'v176';
const TAG = `${REGION}-${VER}`;
const REPO = 'mickey9910326/mabitsequal-builds';
const ASSET = `mabi_${REGION}_${VER}.sqlite`;
const SHA_ASSET = `${ASSET}.sha256`;

const FRONT = path.resolve(import.meta.dirname, '..');
const CACHE_DIR = path.join(FRONT, '.cache', 'mabitsequal');
const FULL_SQLITE = path.join(CACHE_DIR, ASSET);
const META_PATH = path.join(FRONT, '.cache', 'build-data-meta.json');

// Set to a local mabitsequal build (e.g. an unpublished version) to skip gh.
const LOCAL_SQLITE = process.env.MABITSEQUAL_SQLITE;

// bin/ is where build.ps1 puts the exe; gamedata/ sits next to it.
const OUT_GAMEDATA = path.join(FRONT, '..', 'bin', 'gamedata');
const OUT_DB = path.join(OUT_GAMEDATA, `mabi_${REGION}.sqlite`);
const OUT_ICONS_DB = path.join(OUT_GAMEDATA, 'icons.sqlite');
// For a future updater: tells a data change apart and verifies downloads.
const OUT_MANIFEST = path.join(OUT_GAMEDATA, 'manifest.json');
const MANIFEST_SCHEMA = 1;
const PUBLIC = path.join(FRONT, 'public');
const OUT_ARCANA = path.join(PUBLIC, 'icons', 'arcana');
// Left over from builds before gamedata/: remove so Vite stops embedding them.
const LEGACY_PUBLIC = [path.join(PUBLIC, 'db'),
    ...['skill', 'cc', 'item', 'title'].map(k => path.join(PUBLIC, 'icons', k))];

// Arcana icons aren't in the upstream sqlite; they ship in the repo's own
// assets/ dir one directory above front/.
const ARCANA_ICON_SRC = path.join(FRONT, '..', 'assets');

// race has no icon_id column in mabitsequal schema — skipped.
const ICON_SOURCES = [
    { kind: 'skill', table: 'skill', id: 'skill_id' },
    { kind: 'cc',    table: 'character_condition', id: 'condition_id' },
    { kind: 'item',  table: 'item', id: 'item_id' },
    { kind: 'title', table: 'title', id: 'title_id' },
];

// Synthetic CCs have no upstream icon; borrow another icon (kind 'cc' or 'skill').
// Keep in sync with BARDSONG_CC_ID in front/src/lib/bardsongTrack.ts.
// CC 323 傷害詛咒 2 is real but has no upstream icon; 元素騎士's 注魔 stands in.
const SYNTHETIC_CC_ICONS = [
    { ccId: 900206, from: { kind: 'cc', id: 624 } },
    { ccId: 323, from: { kind: 'skill', id: 59027 } },
];

// `optional: true` — table may be absent from older upstream sqlites (optionset:
// mabitsequal schema >= 4, metalware_ability: >= 5); emit an empty table then.
// `extra` — additional columns copied verbatim beyond id + name.
const LIST_SOURCES = [
    { dst: 'race',                src: 'race',                id: 'race_id' },
    { dst: 'skill',               src: 'skill',               id: 'skill_id',
      extra: { available_race: 'INTEGER' } },
    { dst: 'character_condition', src: 'character_condition', id: 'condition_id' },
    { dst: 'item',                src: 'item',                id: 'item_id',
      extra: { description: 'TEXT' } },
    { dst: 'optionset',           src: 'optionset',           id: 'optionset_id', optional: true,
      nameExpr: `COALESCE(${ENCHANT_NAME_SQL}, english_name)`,
      extra: { level: 'INTEGER', description: 'TEXT' } },
    { dst: 'metalware_ability',   src: 'metalware_ability',   id: 'ability_id',   optional: true,
      nameExpr: 'name',
      extra: { initial_value: 'REAL', value_per_level: 'REAL', base_max_level: 'INTEGER',
               standard: 'REAL', is_float: 'INTEGER', sub_desc: 'TEXT' } },
    { dst: 'manual_form',         src: 'manual_form',         id: 'form_id',      optional: true,
      nameExpr: 'name',
      extra: { product_item_id: 'INTEGER', manual_item_id: 'INTEGER', level: 'INTEGER' } },
    { dst: 'item_upgrade',        src: 'item_upgrade',        id: 'upgrade_id',   optional: true,
      nameExpr: 'name', extra: { description: 'TEXT' } },
];

async function exists(p) {
    try { await fs.access(p); return true; } catch { return false; }
}

async function sha256File(p) {
    const h = createHash('sha256');
    const fh = await fs.open(p);
    try {
        for await (const chunk of fh.createReadStream()) h.update(chunk);
    } finally {
        await fh.close();
    }
    return h.digest('hex');
}

async function loadMeta() {
    try { return JSON.parse(await fs.readFile(META_PATH, 'utf8')); }
    catch { return {}; }
}

async function saveMeta(meta) {
    await fs.mkdir(path.dirname(META_PATH), { recursive: true });
    await fs.writeFile(META_PATH, JSON.stringify(meta, null, 2));
}

function ghDownload(asset, destDir) {
    return new Promise((resolve, reject) => {
        const child = spawn(
            process.platform === 'win32' ? 'gh.exe' : 'gh',
            [
                'release', 'download', TAG,
                '--repo', REPO,
                '--pattern', asset,
                '--dir', destDir,
                '--clobber',
            ],
            { stdio: 'inherit' },
        );
        child.on('close', code => code === 0 ? resolve() : reject(new Error(`gh exit ${code}`)));
        child.on('error', reject);
    });
}

async function ensureSourceSqlite() {
    if (LOCAL_SQLITE) {
        const sha = await sha256File(LOCAL_SQLITE);
        console.log(`[build-data] using local ${LOCAL_SQLITE} (sha=${sha.slice(0, 12)}).`);
        return { sha, path: LOCAL_SQLITE, fetched: false };
    }

    const meta = await loadMeta();

    await fs.mkdir(CACHE_DIR, { recursive: true });
    await ghDownload(SHA_ASSET, CACHE_DIR);
    const shaPath = path.join(CACHE_DIR, SHA_ASSET);
    const upstreamSha = (await fs.readFile(shaPath, 'utf8')).trim().split(/\s+/)[0];

    if (meta.upstreamSha === upstreamSha && await exists(FULL_SQLITE)) {
        return { sha: upstreamSha, path: FULL_SQLITE, fetched: false };
    }

    console.log(`[build-data] fetching ${ASSET} (sha=${upstreamSha.slice(0, 12)})...`);
    await ghDownload(ASSET, CACHE_DIR);
    const localSha = await sha256File(FULL_SQLITE);
    if (localSha !== upstreamSha) {
        throw new Error(`sha mismatch: expected ${upstreamSha}, got ${localSha}`);
    }
    console.log(`[build-data] verified ${ASSET}.`);
    return { sha: upstreamSha, path: FULL_SQLITE, fetched: true };
}

// Writes to a temp file and renames, so a failed build never leaves a torn file.
async function writeSqlite(out, build) {
    await fs.mkdir(path.dirname(out), { recursive: true });
    const tmp = `${out}.tmp`;
    await fs.rm(tmp, { force: true });
    const dst = new Database(tmp);
    try {
        dst.pragma('journal_mode = OFF');
        dst.pragma('synchronous = OFF');
        build(dst);
    } finally {
        dst.close();
    }
    try {
        await fs.rename(tmp, out);
    } catch (err) {
        throw new Error(`cannot replace ${out} (is a running mogugi holding it open?): ${err.message}`);
    }
    const size = (await fs.stat(out)).size;
    console.log(`[build-data] ${path.basename(out)}: ${(size / 1024 / 1024).toFixed(1)} MB`);
}

function writeSourceMeta(dst, sha) {
    const insert = dst.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)');
    insert.run('source_tag', TAG);
    insert.run('source_sha256', sha);
}

// icon: one row per distinct PNG (same bytes share one row).
// map: (kind, id) -> icon_id; synthetic cc ids point at their source's icon.
function buildIconsDb(src, sha) {
    return writeSqlite(OUT_ICONS_DB, dst => {
        dst.exec(`
            CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
            CREATE TABLE icon (icon_id INTEGER PRIMARY KEY, png BLOB NOT NULL);
            CREATE TABLE map (
                kind    TEXT    NOT NULL,
                id      INTEGER NOT NULL,
                icon_id INTEGER NOT NULL REFERENCES icon(icon_id),
                PRIMARY KEY (kind, id)
            ) WITHOUT ROWID;
        `);
        writeSourceMeta(dst, sha);

        const insertIcon = dst.prepare('INSERT INTO icon (icon_id, png) VALUES (?, ?)');
        const insertMap = dst.prepare('INSERT INTO map (kind, id, icon_id) VALUES (?, ?, ?)');
        const byHash = new Map();   // png sha256 -> our icon_id
        const byUpstream = new Map(); // upstream icon_id -> our icon_id
        const iconFor = src.prepare('SELECT image_png AS png FROM icon WHERE icon_id = ?');
        const ourIcon = upstreamId => {
            let id = byUpstream.get(upstreamId);
            if (id !== undefined) return id;
            const { png } = iconFor.get(upstreamId);
            const h = createHash('sha256').update(png).digest('hex');
            id = byHash.get(h);
            if (id === undefined) {
                id = upstreamId;
                insertIcon.run(id, png);
                byHash.set(h, id);
            }
            byUpstream.set(upstreamId, id);
            return id;
        };

        dst.transaction(() => {
            for (const { kind, table, id } of ICON_SOURCES) {
                const rows = src.prepare(
                    `SELECT t.${id} AS id, t.icon_id AS icon_id
                     FROM ${table} t
                     JOIN icon i ON t.icon_id = i.icon_id`
                ).all();
                for (const r of rows) insertMap.run(kind, r.id, ourIcon(r.icon_id));
                console.log(`[build-data] mapped ${rows.length} ${kind} icons.`);
            }

            // A missing source icon must fail the build: a silent skip leaves the
            // synthetic lane rendering a broken image with nothing to catch the drift.
            const lookup = dst.prepare('SELECT icon_id FROM map WHERE kind = ? AND id = ?');
            for (const { ccId, from } of SYNTHETIC_CC_ICONS) {
                const hit = lookup.get(from.kind, from.id);
                if (!hit) {
                    throw new Error(`synthetic cc icon: source ${from.kind} ${from.id} for cc ${ccId} has no icon`);
                }
                dst.prepare('INSERT OR REPLACE INTO map (kind, id, icon_id) VALUES (?, ?, ?)').run('cc', ccId, hit.icon_id);
                console.log(`[build-data] mapped synthetic cc icon ${ccId} (from ${from.kind} ${from.id}).`);
            }
        })();
        console.log(`[build-data] wrote ${byHash.size} distinct icons.`);
    });
}

// Copied from the repo, not the sqlite. A missing/empty source must fail the
// build, not skip.
async function listArcanaFiles() {
    return (await exists(ARCANA_ICON_SRC) ? await fs.readdir(ARCANA_ICON_SRC) : [])
        .filter(f => /^icon_arcana_\d+\.png$/.test(f)).sort();
}

// Names and sizes of the arcana sources, so an edited asset changes the output key.
async function arcanaSignature(files) {
    const parts = [];
    for (const f of files) parts.push(`${f}:${(await fs.stat(path.join(ARCANA_ICON_SRC, f))).size}`);
    return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 12);
}

async function copyArcanaIcons(arcanaFiles) {
    for (const p of LEGACY_PUBLIC) await fs.rm(p, { recursive: true, force: true });
    await fs.rm(OUT_ARCANA, { recursive: true, force: true });
    await fs.mkdir(OUT_ARCANA, { recursive: true });
    for (const f of arcanaFiles) {
        await fs.copyFile(path.join(ARCANA_ICON_SRC, f), path.join(OUT_ARCANA, f));
    }
    console.log(`[build-data] wrote ${arcanaFiles.length} arcana icons.`);
}

function buildLeanDb(src, sha) {
    return writeSqlite(OUT_DB, dst => buildLeanTables(src, dst, sha));
}

function buildLeanTables(src, dst, sha) {
    dst.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);');
    for (const { dst: dstTable, extra } of LIST_SOURCES) {
        const extraCols = Object.entries(extra ?? {}).map(([c, t]) => `, ${c} ${t}`).join('');
        dst.exec(`CREATE TABLE ${dstTable} (id INTEGER PRIMARY KEY, name TEXT${extraCols});`);
    }

    const metaRows = src.prepare('SELECT key, value FROM meta').all();
    const insertMeta = dst.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
    for (const m of metaRows) insertMeta.run(m.key, m.value);
    writeSourceMeta(dst, sha);

    const srcHasTable = name => src.prepare(
        `SELECT 1 FROM sqlite_master WHERE type='table' AND name=?`
    ).get(name) !== undefined;

    for (const { dst: dstTable, src: srcTable, id, optional, extra, nameExpr } of LIST_SOURCES) {
        if (optional && !srcHasTable(srcTable)) {
            console.warn(`[build-data] source table '${srcTable}' missing upstream — emitted empty (needs a newer mabitsequal build).`);
            continue;
        }
        const extraCols = Object.keys(extra ?? {});
        const cols = ['id', 'name', ...extraCols];
        const insert = dst.prepare(
            `INSERT INTO ${dstTable} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`
        );
        const selExtra = extraCols.map(c => `, ${c}`).join('');
        const rows = src.prepare(
            `SELECT ${id} AS id, ${nameExpr ?? 'COALESCE(local_name, english_name)'} AS name${selExtra} FROM ${srcTable}`
        ).all();
        const tx = dst.transaction(() => {
            for (const r of rows) insert.run(r.id, r.name, ...extraCols.map(c => r[c]));
        });
        tx();
        console.log(`[build-data] wrote ${rows.length} ${dstTable} rows.`);
    }

    writeGearTables(src, dst);
}

async function writeManifest() {
    const files = [];
    for (const p of [OUT_DB, OUT_ICONS_DB]) {
        files.push({ name: path.basename(p), size: (await fs.stat(p)).size, sha256: await sha256File(p) });
    }
    const manifest = { schema: MANIFEST_SCHEMA, source: TAG, buildVersion: BUILD_VERSION, files };
    await fs.writeFile(OUT_MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
    console.log(`[build-data] wrote manifest.json.`);
}

// Throws unless manifest.json matches this build and every listed file's size and hash.
async function verifyManifest() {
    const m = JSON.parse(await fs.readFile(OUT_MANIFEST, 'utf8'));
    if (m.schema !== MANIFEST_SCHEMA || m.source !== TAG || m.buildVersion !== BUILD_VERSION) {
        throw new Error(`manifest.json header mismatch: ${JSON.stringify({ ...m, files: undefined })}`);
    }
    const names = m.files.map(f => f.name).sort().join(',');
    const want = [OUT_DB, OUT_ICONS_DB].map(p => path.basename(p)).sort().join(',');
    if (names !== want) throw new Error(`manifest.json lists ${names}, want ${want}`);
    for (const f of m.files) {
        const p = path.join(OUT_GAMEDATA, f.name);
        const size = (await fs.stat(p)).size;
        const sha = await sha256File(p);
        if (size !== f.size || sha !== f.sha256) {
            throw new Error(`manifest.json: ${f.name} is ${size} B ${sha.slice(0, 12)}, manifest says ${f.size} B ${String(f.sha256).slice(0, 12)}`);
        }
    }
}

async function main() {
    const { sha, path: srcPath } = await ensureSourceSqlite();
    // Hash the extraction scripts into the key too, so a schema change that
    // forgets to bump BUILD_VERSION still invalidates the cached outputs.
    const scriptSha = (await Promise.all(['./build-data.mjs', './gear-tables.mjs']
        .map(async f => (await sha256File(new URL(f, import.meta.url))).slice(0, 12)))).join('-');
    const arcanaFiles = await listArcanaFiles();
    if (arcanaFiles.length === 0) {
        throw new Error(`arcana icons: no icon_arcana_*.png found under ${ARCANA_ICON_SRC}`);
    }
    const outputKey = `${sha}-v${BUILD_VERSION}-${scriptSha}-${await arcanaSignature(arcanaFiles)}`;

    const meta = await loadMeta();
    if (
        meta.outputKey === outputKey
        && await exists(OUT_DB)
        && await exists(OUT_ICONS_DB)
        && await exists(OUT_ARCANA)
        && await verifyManifest().then(() => true, () => false)
    ) {
        console.log(`[build-data] outputs already current.`);
        return;
    }

    const src = new Database(srcPath, { readonly: true });
    try {
        await copyArcanaIcons(arcanaFiles);
        await buildIconsDb(src, sha);
        await buildLeanDb(src, sha);
    } finally {
        src.close();
    }
    // Last, once both files are final; then re-read to catch any drift.
    await writeManifest();
    await verifyManifest();

    await saveMeta({ upstreamSha: sha, outputKey });
    console.log(`[build-data] done.`);
}

main().catch(err => {
    console.error(err);
    process.exit(1);
});
