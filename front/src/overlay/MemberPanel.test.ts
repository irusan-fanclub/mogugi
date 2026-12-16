// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount } from '@vue/test-utils';

const bridge = vi.hoisted(() => ({ emit: vi.fn() }));
vi.mock('@/lib/desktopBridge', () => ({
    emitDesktop: (name: string, data?: unknown) => { bridge.emit(name, data); return Promise.resolve(); },
}));

import { liveParty, ownerCharacterName } from '@/store';
import type { MemberFilter } from '@/lib/memberFilter';
import MemberPanel from './MemberPanel.vue';

const mk = (members: MemberFilter[]) => mount(MemberPanel, { props: { members } });

beforeEach(() => {
    bridge.emit.mockClear();
    ownerCharacterName.value = 'Me';
    liveParty.value = [{ Id: '1', Name: 'Me' }, { Id: '2', Name: 'Bob' }];
});

describe('MemberPanel', () => {
    it('lists the current party, self first, with no delete or drag', () => {
        const w = mk([{ name: 'Gone', all: true, ccParty: true, cooldown: true }]);
        const rows = w.findAll('[data-member-row]');
        expect(rows.map(r => r.find('.mp-name').text())).toEqual(['Me（自己）', 'Bob']);
        expect(w.find('[data-member-delete]').exists()).toBe(false);
        expect(w.find('[draggable="true"]').exists()).toBe(false);
    });

    it('reads checked state from members and disables per the cell rules', () => {
        const w = mk([{ name: 'Bob', all: false, ccParty: true, cooldown: false }]);
        const bob = w.findAll('[data-member-row]')[1];
        const cell = (k: string) => bob.find(`[data-cell="${k}"]`).element as HTMLInputElement;
        expect(cell('all').checked).toBe(false);
        expect(cell('cooldown').checked).toBe(false);
        expect(cell('ccParty').disabled).toBe(true);
        expect(cell('cooldown').disabled).toBe(true);
        const me = w.findAll('[data-member-row]')[0];
        expect((me.find('[data-cell="ccParty"]').element as HTMLInputElement).disabled).toBe(true);
        expect((me.find('[data-cell="cooldown"]').element as HTMLInputElement).disabled).toBe(false);
    });

    it('emits set-member on click and does not change the members prop', async () => {
        const members: MemberFilter[] = [];
        const w = mk(members);
        await w.findAll('[data-member-row]')[1].find('[data-cell="all"]').setValue(false);
        expect(bridge.emit).toHaveBeenCalledWith('overlay:set-member', { name: 'Bob', key: 'all', value: false });
        expect(members).toEqual([]);
    });

    it('says so when there is no party', () => {
        liveParty.value = [];
        ownerCharacterName.value = '';
        expect(mk([]).text()).toContain('沒有隊伍');
    });
});
