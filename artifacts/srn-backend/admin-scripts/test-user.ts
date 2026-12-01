/**
 * Test-user snapshot / reset.
 *
 * Lets one account be used for repeated end-to-end test workflows (apply, approve, reject,
 * donate, upload photos ...) and then be put back exactly as it was.
 *
 *   npx ts-node admin-scripts/test-user.ts snapshot --email <email> [--force]
 *   npx ts-node admin-scripts/test-user.ts reset    --email <email>            # dry run: shows the plan
 *   npx ts-node admin-scripts/test-user.ts reset    --email <email> --apply    # performs it
 *
 * Scope: only rows owned by that user (and Donation rows of that user's payments). Reset runs in
 * one transaction. Refresh tokens (login sessions) are left alone. Emails already sent, and
 * uploaded photo / screenshot files, cannot be undone; ID card images of memberships that only
 * existed during the test are removed from storage.
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { Client, types } from 'pg';
import { createClient } from '@supabase/supabase-js';

// Keep timestamps and dates as the exact strings Postgres stores. Parsing them into JS Dates
// would shift "timestamp without time zone" values by the local UTC offset on restore.
types.setTypeParser(1114, v => v);
types.setTypeParser(1184, v => v);
types.setTypeParser(1082, v => v);

type Row = Record<string, unknown> & { id: string };
type Snapshot = { email: string; takenAt: string; user: Row; tables: Record<string, Row[]>; donations: Row[] };
export type ResetResult = { applied: boolean; plan: string[]; removedMemberships: string[] };

// Tables holding rows owned by a user, and the owning column.
const OWNED: [table: string, owner: string][] = [
  ['Payment', 'userId'], ['ManualPayment', 'userId'], ['Membership', 'userId'], ['DonationRecord', 'userId'],
  ['Notification', 'userId'], ['EventRegistration', 'userId'], ['Complaint', 'userId'], ['JanmantArticle', 'userId'],
  ['PostApplication', 'userId'], ['Post', 'authorId'], ['ForumThread', 'userId'], ['ForumComment', 'userId'],
];

const q = (name: string) => `"${name.replace(/"/g, '""')}"`;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const snapshotDir = () => process.env.TEST_USER_SNAPSHOT_DIR || path.join(__dirname, '..', 'tmp', 'test-user-snapshots');
export const snapshotPath = (email: string) => path.join(snapshotDir(), `${email.replace(/[^a-z0-9@._-]/gi, '_')}.json`);

const rowsOf = async (db: Client, table: string, column: string, values: string[]) =>
  values.length ? (await db.query(`SELECT * FROM ${q(table)} WHERE ${q(column)} = ANY($1::text[]) ORDER BY id`, [values])).rows as Row[] : [];

async function capture(db: Client, userId: string) {
  const tables: Record<string, Row[]> = {};
  for (const [table, owner] of OWNED) tables[table] = await rowsOf(db, table, owner, [userId]);
  const donations = await rowsOf(db, 'Donation', 'paymentId', tables.Payment.map(p => p.id));
  return { tables, donations };
}

async function upsert(db: Client, table: string, row: Row) {
  const cols = Object.keys(row);
  const updates = cols.filter(c => c !== 'id').map(c => `${q(c)} = EXCLUDED.${q(c)}`).join(', ');
  await db.query(
    `INSERT INTO ${q(table)} (${cols.map(q).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})
     ON CONFLICT (id) DO ${updates ? `UPDATE SET ${updates}` : 'NOTHING'}`,
    cols.map(c => row[c]),
  );
}

export async function snapshot(db: Client, email: string, { force = false } = {}) {
  const file = snapshotPath(email);
  if (fs.existsSync(file) && !force) {
    throw new Error(`A snapshot already exists (${file}). Use --force only if the account is currently in the state you want to keep.`);
  }
  const user = (await db.query('SELECT * FROM "User" WHERE lower(email) = lower($1)', [email])).rows[0] as Row | undefined;
  if (!user) throw new Error(`No user with email ${email}`);
  await db.query('BEGIN READ ONLY');
  const { tables, donations } = await capture(db, user.id);
  await db.query('ROLLBACK');
  const snap: Snapshot = { email: String(user.email), takenAt: new Date().toISOString(), user, tables, donations };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(snap, null, 2), { mode: 0o600 });
  console.log(`Snapshot saved: ${file}`);
  for (const [t, rows] of Object.entries(tables)) if (rows.length) console.log(`  ${t}: ${rows.length}`);
  if (donations.length) console.log(`  Donation: ${donations.length}`);
  return file;
}

export async function reset(db: Client, email: string, { apply = false } = {}): Promise<ResetResult> {
  const file = snapshotPath(email);
  if (!fs.existsSync(file)) throw new Error(`No snapshot for ${email}. Run "snapshot" first.`);
  const snap: Snapshot = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (snap.email.toLowerCase() !== email.toLowerCase()) throw new Error('Snapshot email does not match --email');
  const userId = snap.user.id;

  await db.query('BEGIN');
  try {
    const plan: string[] = [];
    const currentUser = (await db.query('SELECT * FROM "User" WHERE id = $1', [userId])).rows[0] as Row | undefined;
    const userChanges = Object.keys(snap.user).filter(c => !currentUser || !same(currentUser[c], snap.user[c]));
    if (userChanges.length) plan.push(`User: restore ${currentUser ? userChanges.join(', ') : 'deleted account'}`);
    if (apply && userChanges.length) await upsert(db, 'User', snap.user);

    const { tables: now, donations: nowDonations } = await capture(db, userId);
    const removedMemberships: string[] = [];
    const work: [string, Row[], Row[]][] = [...OWNED.map(([t]) => [t, now[t], snap.tables[t] || []] as [string, Row[], Row[]]), ['Donation', nowDonations, snap.donations]];
    for (const [table, current, saved] of work) {
      const keep = new Set(saved.map(r => r.id));
      const extra = current.filter(r => !keep.has(r.id));
      const changed = saved.filter(s => { const c = current.find(r => r.id === s.id); return !c || Object.keys(s).some(k => !same(c[k], s[k])); });
      if (extra.length) plan.push(`${table}: delete ${extra.length} created during testing`);
      if (changed.length) plan.push(`${table}: restore ${changed.length} changed/deleted`);
      if (table === 'Membership') removedMemberships.push(...extra.map(r => r.id));
      if (apply && extra.length) await db.query(`DELETE FROM ${q(table)} WHERE id = ANY($1::text[])`, [extra.map(r => r.id)]);
    }
    if (apply) {
      // Restore in dependency order: payments before their donations, threads before comments.
      for (const [table] of [...OWNED, ['Donation']]) {
        const saved = table === 'Donation' ? snap.donations : snap.tables[table] || [];
        for (const row of saved) await upsert(db, table, row);
      }
    }

    if (!plan.length) {
      await db.query('ROLLBACK');
      console.log(`${email} already matches the snapshot from ${snap.takenAt}. Nothing to do.`);
      return { applied: false, plan, removedMemberships };
    }
    console.log(`${apply ? 'Resetting' : 'DRY RUN, no changes made. Would reset'} ${email} to snapshot from ${snap.takenAt}:`);
    plan.forEach(p => console.log(`  - ${p}`));
    if (!apply) {
      await db.query('ROLLBACK');
      console.log('Run again with --apply to perform it.');
      return { applied: false, plan, removedMemberships };
    }
    await db.query('COMMIT');
    console.log('Database reset committed.');

    if (removedMemberships.length && process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      const storage = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY).storage.from('id-cards');
      const { error } = await storage.remove(removedMemberships.map(id => `${id}.png`));
      console.log(error ? `Warning: could not remove test ID card images: ${error.message}` : `Removed ${removedMemberships.length} test ID card image(s).`);
    }
    return { applied: true, plan, removedMemberships };
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {});
    throw err;
  }
}

if (require.main === module) {
  const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const flag = (name: string) => process.argv.includes(`--${name}`);
  (async () => {
    const [command] = process.argv.slice(2);
    const email = arg('email');
    if (!['snapshot', 'reset'].includes(command) || !email) {
      console.log('Usage: test-user.ts snapshot|reset --email <email> [--apply] [--force]');
      process.exit(1);
    }
    const db = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    try {
      if (command === 'snapshot') await snapshot(db, email, { force: flag('force') });
      else await reset(db, email, { apply: flag('apply') });
    } finally {
      await db.end();
    }
  })().catch(err => { console.error(`Error: ${err.message}`); process.exit(1); });
}
