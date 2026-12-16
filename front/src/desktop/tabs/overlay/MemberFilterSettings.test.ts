// @vitest-environment happy-dom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { ref } from 'vue';
import { mount, VueWrapper } from '@vue/test-utils';
import { defaultOverlaySettings, type OverlaySettings } from '@/lib/overlaySettings';
import { memberRows } from '@/lib/memberFilter';
import { liveParty, ownerCharacterName } from '@/store';

const settings = ref<OverlaySettings>(defaultOverlaySettings());
vi.mock('../../overlay/overlayLink', () => ({
    get overlaySettings() { return settings; },
    updateOverlaySettings: (mut: (s: OverlaySettings) => void) => {
        const next = JSON.parse(JSON.stringify(settings.value)) as OverlaySettings;
        mut(next);
        settings.value = next;
    },
}));

import MemberFilterSettings from './MemberFilterSettings.vue';

let w: VueWrapper | null = null;
beforeEach(() => {
    settings.value = defaultOverlaySettings();
    liveParty.value = [{ Id: '1', Name: 'Me' }, { Id: '2', Name: 'B' }];
    ownerCharacterName.value = 'Me';
});
afterEach(() => { w?.unmount(); w = null; });

const memberRow = (name: string) => w!.findAll('[data-member-row]').find(r => r.text().includes(name))!;
const cell = (row: ReturnType<typeof memberRow>, k: string) => row.get(`[data-cell="${k}"]`);
const filtered = () => w!.findAll('[data-filtered-row]');
const flags = (...m: [string, boolean, boolean, boolean][]) => m.map(([name, all, ccParty, cooldown]) => ({ name, all, ccParty, cooldown }));

describe('memberRows', () => {
    it('puts self first, keeps roster order, no duplicates', () => {
        expect(memberRows([{ Id: '1', Name: 'Me' }, { Id: '2', Name: 'B' }], 'Me'))
            .toEqual([{ name: 'Me', isSelf: true }, { name: 'B', isSelf: false }]);
        expect(memberRows([{ Id: '2', Name: 'B' }, { Id: '1', Name: 'Me' }], 'Me')[0]).toEqual({ name: 'Me', isSelf: true });
    });
    it('adds self even when not in the roster, omits it when the name is empty', () => {
        expect(memberRows([], 'Me')).toEqual([{ name: 'Me', isSelf: true }]);
        expect(memberRows([], '')).toEqual([]);
    });
});

describe('MemberFilterSettings', () => {
    it('toggling B 隊伍CC remembers B; re-checking keeps the row; 刪除 removes it', async () => {
        w = mount(MemberFilterSettings);
        expect(w.text()).toContain('（自己）');
        expect(filtered()).toHaveLength(0);
        await cell(memberRow('B'), 'ccParty').trigger('click');
        expect(settings.value.members).toEqual(flags(['B', true, false, true]));
        expect(filtered()).toHaveLength(1);
        await cell(memberRow('B'), 'ccParty').trigger('click');
        expect(settings.value.members).toEqual(flags(['B', true, true, true]));
        expect(filtered()).toHaveLength(1);
        await filtered()[0].get('[data-member-delete]').trigger('click');
        expect(settings.value.members).toEqual([]);
        expect(filtered()).toHaveLength(0);
    });

    it('self 隊伍CC is disabled', () => {
        w = mount(MemberFilterSettings);
        expect(cell(memberRow('Me'), 'ccParty').attributes('disabled')).toBeDefined();
        expect(cell(memberRow('B'), 'ccParty').attributes('disabled')).toBeUndefined();
    });

    it('self 隊伍CC is also disabled in the filtered list, others are not', () => {
        settings.value.members = flags(['Me', true, true, false], ['B', true, true, true]);
        w = mount(MemberFilterSettings);
        const row = (n: string) => filtered().find(r => r.text().includes(n))!;
        expect(cell(row('Me'), 'ccParty').attributes('disabled')).toBeDefined();
        expect(cell(row('B'), 'ccParty').attributes('disabled')).toBeUndefined();
    });

    it('整體 off disables the other two but keeps their stored value', async () => {
        settings.value.members = flags(['B', true, false, true]);
        w = mount(MemberFilterSettings);
        await cell(memberRow('B'), 'all').trigger('click');
        expect(settings.value.members[0].all).toBe(false);
        expect(cell(memberRow('B'), 'ccParty').attributes('disabled')).toBeDefined();
        expect(cell(memberRow('B'), 'cooldown').attributes('disabled')).toBeDefined();
        expect(cell(memberRow('B'), 'ccParty').attributes('aria-checked')).toBe('false');
        expect(cell(memberRow('B'), 'cooldown').attributes('aria-checked')).toBe('true');
        await cell(memberRow('B'), 'all').trigger('click');
        expect(cell(memberRow('B'), 'ccParty').attributes('disabled')).toBeUndefined();
        expect(cell(memberRow('B'), 'ccParty').attributes('aria-checked')).toBe('false');
    });

    it('shows 沒有隊伍 and 沒有已過濾的角色 when empty', () => {
        liveParty.value = [];
        ownerCharacterName.value = '';
        w = mount(MemberFilterSettings);
        expect(w.text()).toContain('沒有隊伍');
        expect(w.text()).toContain('沒有已過濾的角色');
    });

    it('dragging row 0 over row 2 reorders to [b, c, a]', async () => {
        settings.value.members = flags(['a', true, true, true], ['b', true, true, true], ['c', true, true, true]);
        w = mount(MemberFilterSettings);
        await filtered()[0].trigger('dragstart');
        await filtered()[2].trigger('dragover');
        expect(settings.value.members.map(m => m.name)).toEqual(['b', 'c', 'a']);
    });
});
