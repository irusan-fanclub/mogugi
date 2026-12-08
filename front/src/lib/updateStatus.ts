// updateStatus.ts — shared auto-update state for the update bar and About.
import { onBeforeUnmount, onMounted, ref } from 'vue';

export type UpdateState = 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'applying' | 'error' | 'disabled';
export interface UpdateStatus {
    state: UpdateState;
    current: { app: string; dataSource: string; dataBuild: number };
    available: null | { app?: { version: string; notes: string }; data?: { source: string } };
    progress: { done: number; total: number };
    error: string;
    checkedAt?: string | number;
}

const IDLE_MS = 60_000;
const BUSY_MS = 1_000;
// Right after start the server runs its first check within ~10 s; poll faster until it lands.
const EARLY_MS = 3_000;
const EARLY_WINDOW_MS = 30_000;

const status = ref<UpdateStatus | null>(null);
// Set once the user starts an apply, so only apply errors reach the bar.
const applyStarted = ref(false);

// Plain fetch on purpose: a license 403 is caught by the guard on the other /api calls.
async function request(url: string, post: boolean): Promise<UpdateStatus | null> {
    try {
        const r = await fetch(url, post
            ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
            : undefined);
        if (!r.ok) return null;
        const s = await r.json() as UpdateStatus;
        status.value = s;
        if (users > 0) schedule(); // the new state may need a different interval
        return s;
    } catch {
        return null; // the app may be restarting; the next poll tries again
    }
}

export const refresh = () => request('/api/update', false);
export function check() {
    applyStarted.value = false;
    return request('/api/update/check', true);
}
export async function apply(): Promise<UpdateStatus | null> {
    applyStarted.value = true;
    return request('/api/update/apply', true);
}

// One shared poller, alive while at least one component uses the composable.
// gen invalidates a callback that was already running when the timer was reset.
let users = 0;
let gen = 0;
let startedAt = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
function delay(): number {
    const s = status.value;
    if (s?.state === 'downloading' || s?.state === 'applying') return BUSY_MS;
    const early = Date.now() - startedAt < EARLY_WINDOW_MS;
    if (early && (s?.state === 'checking' || (s?.state === 'idle' && !s.checkedAt))) return EARLY_MS;
    return IDLE_MS;
}
function schedule() {
    clearTimeout(timer);
    const g = ++gen;
    timer = setTimeout(async () => {
        await refresh();
        if (users > 0 && gen === g) schedule();
    }, delay());
}
function start() {
    if (users++ > 0) return;
    startedAt = Date.now();
    void refresh().then(() => { if (users > 0 && timer === undefined) schedule(); });
}
function stop() {
    if (--users > 0) return;
    gen++;
    clearTimeout(timer);
    timer = undefined;
}

export function useUpdateStatus() {
    onMounted(start);
    onBeforeUnmount(stop);
    return { status, applyStarted, check, apply };
}

// Test hook: forget shared state between tests.
export function resetUpdateStatus() {
    status.value = null;
    applyStarted.value = false;
    users = 0;
    gen++;
    clearTimeout(timer);
    timer = undefined;
}
