#!/usr/bin/env node
// Copies moguforge's gear calculator into src/vendor/gear at a pinned commit.
// Usage: node scripts/sync-gear.mjs <commit> [--repo <moguforge path>]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const MODULES = [
    'total', 'info', 'sources', 'bonuses', 'farm', 'effects', 'meta', 'rates', 'data', 'normalize',
    'attack', 'weapon-kind', 'armour-kind', 'conditions', 'keys', 'special', 'ranks', 'columns', 'circles', 'detail', 'crit', 'folds', 'final-damage', 'relics', 'base', 'growth', 'stardust', 'sharpness', 'weapon-hand',
    'arcana/index', 'arcana/bishop', 'arcana/dark-mage', 'arcana/alchemic-archer', 'arcana/blast-lancer',
    'arcana/variable-gunner', 'arcana/forbidden-alchemist', 'arcana/melodic-puppeteer',
    'arcana/elemental-knight', 'arcana/sacred-guard', 'arcana/fury-fighter',
].map(name => `${name}.js`);
const FIXTURE = ['code.txt', 'code-packed.txt', 'tables.json', 'expected.json'];
const MODULE_DIR = 'public/_shared/gear';
const FIXTURE_DIR = 'tests/fixtures/gear/shared';

const front = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const sha256 = bytes => createHash('sha256').update(bytes.toString('utf8').replace(/\r\n/g, '\n')).digest('hex');

// The list is fixed, so an import leading out of it would be left behind.
function checkImports(name, text) {
    for (const [, target] of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g)) {
        const file = path.posix.join(path.posix.dirname(name), target);
        if (!/^\.\.?\//.test(target) || !MODULES.includes(file)) throw new Error(`${name} imports ${target}, which is not vendored`);
    }
}

export function syncGear(commit, { repo = path.resolve(front, '../../moguforge'), dest = path.join(front, 'src/vendor/gear') } = {}) {
    const git = (...args) => execFileSync('git', ['-C', repo, ...args], { maxBuffer: 64 * 1024 * 1024 });
    const full = git('rev-parse', '--verify', '--end-of-options', `${commit}^{commit}`).toString().trim();
    const show = file => git('show', `${full}:${file}`);

    // Everything is read and checked before the first write.
    const files = new Map(MODULES.map(name => [name, show(`${MODULE_DIR}/${name}`)]));
    for (const [name, bytes] of files) checkImports(name, bytes.toString('utf8'));
    if (git('ls-tree', '--name-only', full, '--', FIXTURE_DIR).length) {
        for (const name of FIXTURE) files.set(`fixture/${name}`, show(`${FIXTURE_DIR}/${name}`));
    } else {
        console.log(`no fixture at ${FIXTURE_DIR}, skipped`);
    }

    rmSync(path.join(dest, 'fixture'), { recursive: true, force: true });
    const hashes = {};
    for (const [name, bytes] of files) {
        mkdirSync(path.dirname(path.join(dest, name)), { recursive: true });
        writeFileSync(path.join(dest, name), bytes);
        hashes[name] = sha256(bytes);
    }
    const source = { repo: 'moguforge', commit: full, files: hashes };
    writeFileSync(path.join(dest, 'SOURCE.json'), `${JSON.stringify(source, null, 4)}\n`);
    console.log(`synced ${files.size} files from ${full}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const { values, positionals } = parseArgs({ options: { repo: { type: 'string' } }, allowPositionals: true });
    if (positionals.length !== 1) {
        console.error('usage: sync-gear.mjs <commit> [--repo <moguforge path>]');
        process.exit(2);
    }
    syncGear(positionals[0], values.repo ? { repo: path.resolve(values.repo) } : {});
}
