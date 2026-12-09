import { ref } from 'vue';
import { loadSetting, saveSetting } from '@/lib/settingsStorage';

export type TabLabelMode = 'text' | 'icon' | 'both';

const MODES: TabLabelMode[] = ['text', 'icon', 'both'];
const isMode = (v: unknown): v is TabLabelMode => MODES.includes(v as TabLabelMode);

// How the main tab bar labels its tabs; the settings tab edits it.
export const tabLabelMode = ref<TabLabelMode>(loadSetting('tabLabelMode', 'text', isMode));

export function setTabLabelMode(m: TabLabelMode) {
    tabLabelMode.value = m;
    saveSetting('tabLabelMode', m);
}

export const TAB_LABEL_OPTIONS = [
    { value: 'text' as const, label: '文字' },
    { value: 'icon' as const, label: 'ICON' },
    { value: 'both' as const, label: '文字+ICON' },
];
