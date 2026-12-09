import { LicenseRequiredError } from './configApi';

/** Whether uploads can happen right now (no error details). */
export type DropsState = 'off' | 'on' | 'replay' | 'rejected' | 'noLicense' | 'noServer';

/** The 貢獻資料 switch and the last successful upload. */
export interface DropsStatus {
    enabled: boolean;
    lastCount: number;
    lastAtMs: number;
    state: DropsState;
}

async function call(init?: RequestInit): Promise<DropsStatus> {
    const r = await fetch('/api/drops', init);
    if (r.status === 403) throw new LicenseRequiredError();
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json() as DropsStatus;
}

export const getDrops = () => call();
export const putDrops = (enabled: boolean) => call({
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }),
});
