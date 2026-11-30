// SCRUM-368: the rooms Worker configuration (separate Worker, two deployments, no logs).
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

  it('has only the two Durable Objects (SQLite, free plan): no assets, no database', () => {
    for (const c of [live, preview]) {
      expect(c.durable_objects.bindings).toEqual([
        { name: 'ROOM', class_name: 'Room' },
        { name: 'GUARD', class_name: 'Guard' },
      ]);
      expect(c.migrations).toEqual([{ tag: 'v1', new_sqlite_classes: ['Room', 'Guard'] }]);
      expect(c.assets).toBeUndefined();
      expect(c.d1_databases).toEqual([]);
      expect(c.kv_namespaces).toEqual([]);
    }
  });

  it('saves no logs or traces (request URLs carry the room code)', () => {
    for (const c of [live, preview]) expect(c.observability).toEqual({ enabled: false });
  });

  it('leaves the main app Worker without Durable Objects', () => {
    expect(main.durable_objects.bindings).toEqual([]);
    expect(main.migrations).toEqual([]);
  });
});
