// CREATE TABLE statements derived from src/schema.ts, for hand-written migrations.
// Usage: node scripts/table-sql.ts <table>…
import { TABLES, type Field } from '../src/schema.ts';

const sqlType = (f: Field) => (f.type === 'int' || f.type === 'bool' ? 'INTEGER' : 'TEXT');

export function createTable(name: string): string {
  const t = TABLES[name];
  const cols = Object.entries(t.fields).map(([n, f]) => `  ${n} ${sqlType(f)}${t.key.includes(n) || f.required ? ' NOT NULL' : ''}`);
  if (t.content) cols.push('  event TEXT', '  edition TEXT', '  seen_at TEXT', '  to_check TEXT', '  source TEXT');
  cols.push(
    '  created_at TEXT NOT NULL', '  created_by INTEGER', '  updated_at TEXT NOT NULL', '  contributor INTEGER',
    '  seq INTEGER NOT NULL', '  deleted INTEGER NOT NULL DEFAULT 0',
    `  PRIMARY KEY (${t.key.join(', ')})`,
  );
  return `CREATE TABLE ${name} (\n${cols.join(',\n')}\n) STRICT;\nCREATE INDEX ${name}_seq ON ${name} (seq);\n`;
}

if (import.meta.filename === process.argv[1]) console.log(process.argv.slice(2).map(createTable).join('\n'));
