import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { TABLES } from '../src/schema';

// Hand-written migrations must keep the database in step with src/schema.ts.
describe('migrations', () => {
  it.each(Object.keys(TABLES))('%s has the columns and key the schema describes', async (name) => {
    const t = TABLES[name];
    const { results } = await env.DB.prepare(`SELECT name, pk FROM pragma_table_info(?)`).bind(name).all<{ name: string; pk: number }>();
    const expected = [...Object.keys(t.fields), ...(t.content ? ['event', 'edition', 'seen_at', 'to_check', 'source'] : []),
      'created_at', 'created_by', 'updated_at', 'contributor', 'seq', 'deleted'];
    expect(results.map((c) => c.name).sort()).toEqual(expected.sort());
    expect(results.filter((c) => c.pk).sort((a, b) => a.pk - b.pk).map((c) => c.name)).toEqual(t.key);
  });

  it('seeds the lists and logs them as changes', async () => {
    const lists = await env.DB.prepare("SELECT count(*) AS n FROM lists WHERE list = 'npc_roles'").first<{ n: number }>();
    expect(lists!.n).toBe(13);
    const orphan = await env.DB.prepare("SELECT count(*) AS n FROM lists l WHERE NOT EXISTS (SELECT 1 FROM changes c WHERE c.seq = l.seq)").first<{ n: number }>();
    expect(orphan!.n).toBe(0);
  });
});
