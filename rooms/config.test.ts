// SCRUM-368: the rooms Worker configuration (separate Worker, two deployments, no logs).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { unstable_readConfig } from 'wrangler';

const file = join(import.meta.dirname, 'wrangler.jsonc');
const live = unstable_readConfig({ config: file, env: undefined });
const preview = unstable_readConfig({ config: file, env: 'preview' });
const main = unstable_readConfig({ config: join(import.meta.dirname, '..', 'wrangler.jsonc') });

describe('rooms Worker configuration', () => {
  it('is its own Worker: live bearmatics-rooms, preview bearmatics-rooms-preview', () => {
    expect(live.name).toBe('bearmatics-rooms');
    expect(preview.name).toBe('bearmatics-rooms-preview');
    expect(main.name).toBe('bearmatics');
    expect(live.vars).toEqual({ ROOMS_ENV: 'live' });
    expect(preview.vars).toEqual({ ROOMS_ENV: 'preview' });
  });

  it('has only the three Durable Objects (SQLite, free plan): no assets, no database', () => {
    for (const c of [live, preview]) {
      expect(c.durable_objects.bindings).toEqual([
        { name: 'ROOM', class_name: 'Room' },
        { name: 'GUARD', class_name: 'Guard' },
        { name: 'LOBBY', class_name: 'Lobby' },
      ]);
      expect(c.migrations).toEqual([
        { tag: 'v1', new_sqlite_classes: ['Room', 'Guard'] },
        { tag: 'v2', new_sqlite_classes: ['Lobby'] },
      ]);
      expect(c.assets).toBeUndefined();
      expect(c.d1_databases).toEqual([]);
      expect(c.kv_namespaces).toEqual([]);
    }
  });

  it('SCRUM-447: observability on for both deployments (logs persisted, 20% traces), like the app', () => {
    for (const c of [live, preview])
      expect(c.observability).toEqual({
        logs: { enabled: true, invocation_logs: true, persist: true },
        traces: { enabled: true, head_sampling_rate: 0.2 },
      });
  });

  it('leaves the main app Worker without Durable Objects', () => {
    expect(main.durable_objects.bindings).toEqual([]);
    expect(main.migrations).toEqual([]);
  });
});

describe('SCRUM-447: the rooms code itself prints nothing', () => {
  it('no console call in any rooms Worker source file', () => {
    for (const f of ['index.ts', 'room.ts', 'lobby.ts', 'guard.ts', '../shared/roomsProtocol.ts'])
      expect(readFileSync(join(import.meta.dirname, f), 'utf8'), f).not.toMatch(/\bconsole\./);
  });
});

describe('SCRUM-368 crfix3: the local no-limits switch is only in the Playwright rooms server', () => {
  const root = join(import.meta.dirname, '..');
  const scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts as Record<
    string,
    string
  >;

  it('no deployed env (live, preview) has ROOMS_LOCAL_NO_LIMITS', () => {
    for (const c of [live, preview]) expect(c.vars).not.toHaveProperty('ROOMS_LOCAL_NO_LIMITS');
    expect(readFileSync(file, 'utf8')).not.toContain('ROOMS_LOCAL_NO_LIMITS');
  });

  it('SCRUM-447: no deployed env and no npm script has the local trail time limit', () => {
    for (const c of [live, preview])
      expect(c.vars).not.toHaveProperty('ROOMS_LOCAL_TRAIL_LIMIT_MS');
    expect(readFileSync(file, 'utf8')).not.toContain('ROOMS_LOCAL_TRAIL_LIMIT_MS');
    for (const s of Object.values(scripts)) expect(s).not.toContain('ROOMS_LOCAL_TRAIL_LIMIT_MS');
  });

  it('no npm script sets it (rooms:dev keeps the real limits for QA)', () => {
    for (const s of Object.values(scripts)) expect(s).not.toContain('ROOMS_LOCAL_NO_LIMITS');
    expect(scripts['rooms:dev']).toContain('--ip 127.0.0.1');
  });

  it("the developer Playwright config's rooms server sets it (loopback only)", () => {
    const cfg = readFileSync(join(root, 'playwright.developer.config.ts'), 'utf8');
    expect(cfg).toContain("command: 'npm run rooms:dev -- --var ROOMS_LOCAL_NO_LIMITS:1'");
  });
});
