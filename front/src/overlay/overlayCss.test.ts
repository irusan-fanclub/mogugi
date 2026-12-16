import { describe, it, expect } from 'vitest';
import css from './overlay.css?raw';

// Two components sharing a class name merge their rules: the 隊友 panel once
// pulled the party CC grid out of its frame this way.
describe('overlay.css', () => {
    it('declares each plain class rule once', () => {
        const names = [...css.matchAll(/^(\.[\w-]+)\s*\{/gm)].map(m => m[1]);
        expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    });
});
