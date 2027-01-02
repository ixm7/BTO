/**
 * Telling the owner of the site, by a notification from the computer itself,
 * that somebody has come while they had it to themselves. Kept apart from the
 * other settings: leave to notify is given to one browser on one machine.
 */
const KEY = 'bridgebreak.arrivals';
/** People already here are met in the first seconds after the page opens: they have not just come. */
const SETTLE_MS = 20_000;
/** Somebody back this soon after the last one left is most likely the same one, whose connection dropped. */
const BACK_MS = 3 * 60_000;

/** Says of each new count whether it is somebody arriving where there was only the owner. */
export function arrivals(openedAt: number): (n: number, now: number) => boolean {
  let before = 1, aloneSince = -Infinity;
  return (n, now) => {
    const came = before <= 1 && n >= 2;
    if (before >= 2 && n <= 1) aloneSince = now;
    before = n;
    return came && now - openedAt >= SETTLE_MS && now - aloneSince >= BACK_MS;
  };
}

export const canNotify = (): boolean => typeof Notification !== 'undefined';

export function notifying(): boolean {
  try { return canNotify() && Notification.permission === 'granted' && localStorage.getItem(KEY) === '1'; } catch { return false; }
}
export function setNotifying(on: boolean): void {
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* no storage */ }
}

/** Ask the browser for leave, if it has not been given: only ever from a click. */
export async function mayNotify(): Promise<boolean> {
  if (!canNotify()) return false;
  if (Notification.permission !== 'default') return Notification.permission === 'granted';
  return (await Notification.requestPermission()) === 'granted';
}

/** Each has a tag of its own: one that shares a tag with an earlier one can take its place without popping up. Pressing it brings this page forward. */
export function notifyArrival(text = 'Somebody is online at Bridge Break'): boolean {
  try {
    const n = new Notification('Bridge Break', { body: text, tag: `bridgebreak-${Date.now()}-${Math.random().toString(36).slice(2, 10)}` });
    n.onclick = () => { window.focus(); n.close(); };
    return true;
  } catch { return false; }
}
