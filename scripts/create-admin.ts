// Creates the first admin, who can then create everyone else through the API.
// Usage: node scripts/create-admin.ts <name>  then run the printed wrangler command.
// The SQL file only holds the token's hash; the token itself is printed once.
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const name = process.argv[2];
if (!name || !/^[\p{L}\p{N} _.-]{2,40}$/u.test(name)) {
  console.error('Usage: node scripts/create-admin.ts <name>');
  process.exit(1);
}
const token = 'adb_' + randomBytes(32).toString('base64url');
const hash = createHash('sha256').update(token).digest('hex');
const now = new Date().toISOString();
const q = (s: string) => `'${s.replaceAll("'", "''")}'`;
const dir = join(import.meta.dirname, '../.wrangler');
mkdirSync(dir, { recursive: true });
const file = join(dir, 'create-admin.sql');
writeFileSync(file, [
  `INSERT INTO contributors (name, role, created_at) VALUES (${q(name)}, 'admin', '${now}');`,
  `INSERT INTO tokens (hash, contributor, created_at) VALUES ('${hash}', (SELECT id FROM contributors WHERE name = ${q(name)}), '${now}');`,
].join('\n') + '\n');
console.log(`Token for ${name} (shown once, keep it in a password manager):\n\n  ${token}\n`);
console.log('Then run:\n\n  npx wrangler d1 execute alidhan-db --remote --file=.wrangler/create-admin.sql\n');
