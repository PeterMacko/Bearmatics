// SCRUM-368: which rooms Worker the app talks to, and the random per-tab player id.

/** The live app's host; only it uses the live rooms Worker. */
export const LIVE_APP_HOST = 'bearmatics.pro22.workers.dev';
export const LIVE_ROOMS_URL = 'wss://bearmatics-rooms.pro22.workers.dev';
/** Branch previews, localhost and anything else share the preview rooms Worker. */
export const PREVIEW_ROOMS_URL = 'wss://bearmatics-rooms-preview.pro22.workers.dev';

const OVERRIDE_RE = /^wss?:\/\/[a-z0-9.-]+(:[0-9]{1,5})?$/i;

/**
 * The rooms address for this page. Override for local dev / e2e (never on the live host):
 * `?rooms=ws://127.0.0.1:8790` in the page address, or `VITE_ROOMS_URL` at build time.
 */
export function roomsUrl(
  location: Readonly<{ hostname: string; search: string }>,
  buildOverride: string | undefined = import.meta.env.VITE_ROOMS_URL as string | undefined,
): string {
  if (location.hostname === LIVE_APP_HOST) return LIVE_ROOMS_URL;
  const fromQuery = new URLSearchParams(location.search).get('rooms');
  if (fromQuery && OVERRIDE_RE.test(fromQuery)) return fromQuery;
  if (buildOverride && OVERRIDE_RE.test(buildOverride)) return buildOverride;
  return PREVIEW_ROOMS_URL;
}

export const TAB_ID_KEY = 'bearmatics-rooms-tab';

/** Storage the tab id lives in (sessionStorage: one id per tab, kept across reloads). */
type TabStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** 16 random characters a-z0-9; no name, account or device identity. */
export function newTabId(random: (n: number) => Uint8Array = randomBytes): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return [...random(16)].map((b) => chars[b % chars.length]).join('');
}

function randomBytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}

/** This tab's id: the stored one, or a new one stored now (a reload keeps the seat). */
export function tabId(storage: TabStorage | null = safeSessionStorage()): string {
  const old = storage?.getItem(TAB_ID_KEY);
  if (old && /^[a-z0-9]{16}$/.test(old)) return old;
  const id = newTabId();
  try {
    storage?.setItem(TAB_ID_KEY, id);
  } catch {
    // storage full or blocked: the id still works until the tab reloads
  }
  return id;
}

function safeSessionStorage(): TabStorage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}
