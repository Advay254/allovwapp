import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getTableColumns, getTableName, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import pg from 'pg';
import * as base from '../db/schema.js';
import * as members from '../db/schema-members.js';
import * as scheduled from '../db/schema-scheduled.js';
import { schema, syncSchema, tables, type Schema } from '../db/schema-sync.js';
import { TEST_DB } from './helpers.js';

describe('typed definitions agree with the schema file', () => {
  const typed = Object.values({ ...base, ...members, ...scheduled }).filter((v) => is(v, PgTable));
  it.each(typed.map((t) => [getTableName(t as PgTable), t as PgTable] as const))(
    '%s',
    (name, table) => {
      const columns = Object.values(getTableColumns(table)).map((c) => c.name);
      expect(columns.sort()).toEqual(Object.keys(tables[name]?.columns ?? {}).sort());
    },
  );
});

const suite = TEST_DB ? describe : describe.skip;

suite('schema sync (real database)', () => {
  const pool = new pg.Pool({ connectionString: TEST_DB });
  const sample = (extra: Partial<Schema> = {}): Schema => ({ ...schema, ...extra });
  const count = async (sql: string) => (await pool.query(sql)).rowCount;

  beforeAll(async () => {
    await pool.query('drop schema if exists allov cascade');
  });
  afterAll(async () => {
    await pool.query('drop schema if exists allov cascade');
    await pool.end();
  });

  it('builds an empty database once, even when two starts collide', async () => {
    const [a, b] = await Promise.all([syncSchema(pool), syncSchema(pool)]);
    expect([a.applied.length, b.applied.length].filter((n) => n === 0)).toHaveLength(1);
    expect([...a.drift, ...b.drift]).toEqual([]);
    expect((await syncSchema(pool)).applied).toEqual([]);
  });

  it('adds a new table and a NOT NULL column with backfill', async () => {
    await pool.query(`insert into allov.workspaces (name) values ('Acme')`);
    const next = sample({
      tables: {
        ...tables,
        notes: { columns: { id: 'integer PRIMARY KEY' } },
        workspaces: {
          ...tables['workspaces'],
          columns: { ...tables['workspaces']!.columns, slug: 'text NOT NULL' },
          backfill: { slug: 'lower(name)' },
        },
      },
    });
    const result = await syncSchema(pool, undefined, next);
    expect(result.applied).toEqual(['column workspaces.slug', 'table notes']);
    expect(await count(`select 1 from allov.workspaces where slug = 'acme'`)).toBe(1);
  });

  it('renames by expand then contract, keeping the old column', async () => {
    const step = {
      id: 'test-copy-name',
      sql: 'alter table allov.workspaces add column title text; update allov.workspaces set title = name',
    };
    await syncSchema(pool, undefined, sample({ steps: [...schema.steps, step] }));
    expect(await count(`select 1 from allov.workspaces where title = name`)).toBe(1);
  });

  it('rolls back a step that fails halfway and retries it cleanly', async () => {
    const half = `insert into allov.system_meta (key, value) values ('half', '1')`;
    const failing = sample({ steps: [{ id: 'test-data', sql: `${half}; select 1/0` }] });
    await expect(syncSchema(pool, undefined, failing)).rejects.toThrow('test-data');
    expect(await count(`select 1 from allov.system_meta where key = 'half'`)).toBe(0);
    await syncSchema(pool, undefined, sample({ steps: [{ id: 'test-data', sql: half }] }));
    expect(await count(`select 1 from allov.system_meta where key = 'half'`)).toBe(1);
  });

  it('recovers when the connection is killed in the middle of a step', async () => {
    const write = `insert into allov.system_meta (key, value) values ('crash', '1')`;
    const crash = sample({
      steps: [{ id: 'test-crash', sql: `${write}; select pg_terminate_backend(pg_backend_pid())` }],
    });
    await expect(syncSchema(pool, undefined, crash)).rejects.toThrow();
    const retry = sample({ steps: [{ id: 'test-crash', sql: write }] });
    expect((await syncSchema(pool, undefined, retry)).applied).toEqual(['step test-crash']);
  });
});
