// sync-gear.test.mjs — syncGear() against a throwaway git repo in a temp dir.
import { describe, it, expect, afterAll, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MODULES, syncGear } from './sync-gear.mjs';

const root = mkdtempSync(path.join(tmpdir(), 'sync-gear-'));
const repo = path.join(root, 'repo');
const dest = path.join(root, 'dest');
afterAll(() => rmSync(root, { recursive: true, force: true }));
// One git process a file: slow while the other suites run.
vi.setConfig({ testTimeout: 30_000 });
vi.spyOn(console, 'log').mockImplementation(() => {});

const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
function commit(files) {
    for (const [name, text] of Object.entries(files)) {
        mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
        writeFileSync(path.join(repo, name), text);
    }
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'x');
    return git('rev-parse', 'HEAD');
}

mkdirSync(repo);
git('init', '-q');
git('config', 'core.autocrlf', 'false');
const modules = Object.fromEntries(MODULES.map(n => [`public/_shared/gear/${n}`, `// ${n}\r\nexport default 1;\r\n`]));
const sha = text => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
const read = name => readFileSync(path.join(dest, name), 'utf8');
const source = () => JSON.parse(read('SOURCE.json'));

describe('syncGear', () => {
    it('copies the modules, records hashes and says when there is no fixture', () => {
        const head = commit({ ...modules, 'public/_shared/gear/page.js': 'not vendored' });
        syncGear(head.slice(0, 7), { repo, dest });
        expect(source()).toMatchObject({ repo: 'moguforge', commit: head });
        expect(Object.keys(source().files)).toEqual(MODULES);
        expect(source().files['total.js']).toBe(sha(read('total.js')));
        expect(existsSync(path.join(dest, 'page.js'))).toBe(false);
        expect(existsSync(path.join(dest, 'fixture'))).toBe(false);
        expect(console.log).toHaveBeenCalledWith(expect.stringContaining('no fixture'));
    });

    it('copies the shared fixture when the source has one', () => {
        const names = ['code.txt', 'code-packed.txt', 'tables.json', 'expected.json'];
        const head = commit(Object.fromEntries(names.map(n => [`tests/fixtures/gear/shared/${n}`, `${n}\n`])));
        syncGear(head, { repo, dest });
        for (const n of names) {
            expect(read(`fixture/${n}`)).toBe(`${n}\n`);
            expect(source().files[`fixture/${n}`]).toBe(sha(`${n}\n`));
        }
    });

    it('follows imports into and out of a subfolder', () => {
        const head = commit({
            'public/_shared/gear/total.js': "import { a } from './arcana/index.js';\n",
            'public/_shared/gear/arcana/index.js': "import { b } from './bishop.js';\nimport { c } from '../keys.js';\n",
        });
        syncGear(head, { repo, dest });
        expect(source().files['arcana/index.js']).toBe(sha(read('arcana/index.js')));
        const bad = commit({ 'public/_shared/gear/arcana/index.js': "import { b } from './keys.js';\n" });
        expect(() => syncGear(bad, { repo, dest })).toThrow(/arcana\/index\.js.*keys\.js/);
        commit({ 'public/_shared/gear/arcana/index.js': 'export default 1;\n' });
    });

    it('refuses a module that imports a file outside the list, writing nothing', () => {
        const before = read('SOURCE.json');
        const total = read('total.js');
        const head = commit({ 'public/_shared/gear/total.js': "import { a } from './basic.js';\n" });
        expect(() => syncGear(head, { repo, dest })).toThrow(/total\.js.*basic\.js/);
        expect(read('SOURCE.json')).toBe(before);
        expect(read('total.js')).toBe(total);
    });
});
