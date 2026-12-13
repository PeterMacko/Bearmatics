// SCRUM-202: how often each level was played today, kept on this device only (localStorage,
// never sent to the server). A play is a lesson finished to its summary whose points were
// saved. One record per account holds today's counts per topic and level; records of older
// days are removed whenever counts are written. SCRUM-403: the keys are "topic:level" (e.g.
// "matching-pairs:1"); counts stored before under "course:level" ("logic:6") are never read, and
// no topic id equals an old course id, so an old count never applies to another game.
import { DAY_MS, dayStartUtc, slovakDay } from '../../shared/slovakDay';
import type { Account } from '../account/api';
import { readJson, writeJson } from '../deviceStore';
import type { Topic } from '../menuTree';

export const PLAYS_KEY = 'bearmatics-plays';

/** The device's own counts: per account key, the day and the counts per "topic:level". */
type Store = Record<string, { day: string; counts: Record<string, number> }>;

/**
 * The account a record belongs to. The app has no stable account ID: kind + username for
 * password accounts, kind + nickname for Google accounts (a nickname change starts that day's
 * counts again; accepted in the scope).
 */
export function playsAccountKey(account: Pick<Account, 'kind' | 'username' | 'nickname'>) {
  return `${account.kind}:${account.kind === 'password' ? account.username : account.nickname}`;
}

const dayNumber = (day: string) => dayStartUtc(day) / DAY_MS;
const dayFromNumber = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);

/**
 * Today's Slovak day. The server's day (from the last progress answer) wins over the device
 * clock: `shift` is how many days the server was ahead of the device's own Slovak date when it
 * answered, so midnight still turns the day while the app stays open.
 */
export function playDay(ms: number, shift: number): string {
  return shift ? dayFromNumber(dayNumber(slovakDay(ms)) + shift) : slovakDay(ms);
}

/** Days between the device's Slovak date at `ms` and the server's `day`. */
export function dayShift(ms: number, serverDay: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(serverDay)) return 0;
  return dayNumber(serverDay) - dayNumber(slovakDay(ms));
}

function readStore(): Store {
  const parsed = readJson(() => localStorage, PLAYS_KEY);
  return parsed && typeof parsed === 'object' ? (parsed as Store) : {};
}

const levelKey = (topic: Topic, level: number) => `${topic}:${level}`;

/** Saved plays of this topic and level (level as shown) on `day` by this account. */
export function playsToday(account: string, day: string, topic: Topic, level: number) {
  const record = readStore()[account];
  if (!record || record.day !== day) return 0;
  const count = record.counts?.[levelKey(topic, level)];
  return typeof count === 'number' && count > 0 ? count : 0;
}

/** One more saved play today; every record of an older day (any account) is removed. */
export function addPlay(account: string, day: string, topic: Topic, level: number) {
  const store = readStore();
  const kept: Store = {};
  for (const [key, record] of Object.entries(store))
    if (record && record.day === day && key !== account) kept[key] = record;
  const counts = store[account]?.day === day ? { ...store[account].counts } : {};
  counts[levelKey(topic, level)] = playsToday(account, day, topic, level) + 1;
  kept[account] = { day, counts };
  // Storage full or blocked: the play simply is not counted on this device.
  writeJson(() => localStorage, PLAYS_KEY, kept);
}
