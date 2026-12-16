// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { nextTick } from 'vue';

type Handler = (data: unknown) => void;
const bridge = vi.hoisted(() => ({
    handlers: new Map<string, Handler[]>(),
    emitted: [] as { name: string; data: unknown }[],
}));
vi.mock('@/lib/desktopBridge', () => ({
    onDesktopEvent: async (name: string, cb: Handler) => {
        const list = bridge.handlers.get(name) ?? [];
        list.push(cb);
        bridge.handlers.set(name, list);
        return () => { bridge.handlers.set(name, (bridge.handlers.get(name) ?? []).filter(h => h !== cb)); };
    },
    emitDesktop: async (name: string, data?: unknown) => { bridge.emitted.push({ name, data }); },
}));

import { resetSettingsForTest, settingsStorage } from '@/lib/settingsStorage';
import { OV } from '@/lib/overlayProtocol';
import { selectedTargetId } from '../tabs/battle/battleSelection';
import { overlaySettings, startOverlayLink, updateOverlaySettings } from './overlayLink';

const fire = (name: string, data?: unknown) => (bridge.handlers.get(name) ?? []).forEach(h => h(data));
const emits = (name: string) => bridge.emitted.filter(e => e.name === name).map(e => e.data);

let stop: () => void;
beforeEach(async () => {
    resetSettingsForTest();
    bridge.handlers.clear();
    bridge.emitted.length = 0;
    selectedTargetId.value = '';
    stop = await startOverlayLink();
    updateOverlaySettings(s => { s.members = []; });
    bridge.emitted.length = 0;
});
afterEach(() => stop());

describe('overlayLink', () => {
    it('emits overlay:target when the selected target changes', async () => {
        selectedTargetId.value = 't1';
        await nextTick();
        expect(emits(OV.target)).toEqual([{ targetId: 't1' }]);
    });

    it('answers overlay:hello with the target and the settings', () => {
        selectedTargetId.value = 't2';
        bridge.emitted.length = 0;
        fire(OV.hello, {});
        expect(emits(OV.target)).toEqual([{ targetId: 't2' }]);
        expect(emits(OV.settings)).toHaveLength(1);
    });

    it('updateOverlaySettings persists and emits', () => {
        updateOverlaySettings(s => { s.scale = 133; });
        expect(overlaySettings.value.scale).toBe(133);
        expect((emits(OV.settings)[0] as { scale: number }).scale).toBe(133);
        expect(JSON.parse(settingsStorage.getItem('overlay')!).scale).toBe(133);
    });

    it('overlay:set-member applies a valid payload through setMember and re-emits', () => {
        bridge.emitted.length = 0;
        fire(OV.setMember, { name: 'Bob', key: 'cooldown', value: false });
        expect(overlaySettings.value.members).toEqual([{ name: 'Bob', all: true, ccParty: true, cooldown: false }]);
        expect(emits(OV.settings)).toHaveLength(1);
    });

    it('overlay:set-member ignores an invalid payload', () => {
        bridge.emitted.length = 0;
        fire(OV.setMember, { name: 'Bob', key: 'nope', value: false });
        fire(OV.setMember, { name: 'Bob', key: 'all', value: 'no' });
        expect(overlaySettings.value.members).toEqual([]);
        expect(emits(OV.settings)).toEqual([]);
    });

    it('stop unregisters the hello listener and the target watch', async () => {
        stop();
        expect(bridge.handlers.get(OV.hello)).toHaveLength(0);
        expect(bridge.handlers.get(OV.setMember)).toHaveLength(0);
        bridge.emitted.length = 0;
        selectedTargetId.value = 't3';
        await nextTick();
        expect(emits(OV.target)).toEqual([]);
    });
});
