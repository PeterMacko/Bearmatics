// rv-server #3: settings keys share the connect query (browser -> Worker) and the internal
// address (Worker -> Room) with the protocol's own names. A setting named like one of them would
// silently overwrite (or be overwritten by) it, so no game may use a reserved name. The list is
// checked against the code too: every literal query name the Worker, the Room or the protocol
// reads or writes must be in it (a new protocol name cannot be forgotten here).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOM_GAMES, ROOM_SETTINGS } from '../shared/roomsProtocol';

/** Query names of the protocol and of the Worker's internal Room address. */
const RESERVED = [
  'v',
  'op',
  'tab',
  'code',
  'game',
  'public',
  'look',
  'from',
  'limit',
  'client',
] as const;

const src = (...p: string[]) => readFileSync(join(import.meta.dirname, '..', ...p), 'utf8');
const FILES = ['rooms/index.ts', 'shared/roomsProtocol.ts', 'src/rooms/roomClient.ts'];

/** Literal names read/written on a query (`q.get('x')`, `search.getAll('x')`, `q.set('x', ..)`). */
function namesUsed(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(
    /\b(?:q|search|searchParams)\.(?:get|getAll|set|has|append)\('(\w+)'/g,
  ))
    out.add(m[1]);
  // `new URLSearchParams({ v: .., op: .., tab: .. })` and the Worker's `internalUrl({ .. })`
  for (const m of text.matchAll(/(?:new URLSearchParams|internalUrl)\(\{([\s\S]*?)\}\)/g))
    for (const k of m[1].matchAll(/(?:^|[,{(]|\n)\s*(\w+)\s*[:,]/g)) out.add(k[1]);
  // spread pieces of the internal address (`{ limit: .. }`, `{ client: key }`, `{ look: .. }`)
  for (const m of text.matchAll(/Record<string, string> = [^;]*?\{ (\w+): /g)) out.add(m[1]);
  return [...out];
}

describe('query names (rv-server #3)', () => {
  it('no game setting uses a protocol / internal query name', () => {
    for (const game of ROOM_GAMES)
      for (const k of ROOM_SETTINGS[game].keys)
        expect(RESERVED as readonly string[], `${game}.${k}`).not.toContain(k);
  });

  it('every literal query name in the Worker, Room, protocol and client is in the reserved list', () => {
    const used = FILES.flatMap((f) => namesUsed(src(f)));
    // the extraction finds the names we know of (guards the regexes themselves)
    for (const k of ['v', 'op', 'tab', 'code', 'game', 'public', 'look', 'from', 'limit', 'client'])
      expect(used, k).toContain(k);
    const unknown = used.filter((k) => !(RESERVED as readonly string[]).includes(k));
    expect(unknown).toEqual([]);
  });
});
