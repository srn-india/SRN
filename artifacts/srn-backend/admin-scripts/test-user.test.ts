/**
 * Integration tests for the test-user snapshot/reset script. They need a real Postgres with the
 * Prisma schema applied (CI provides one). As a safety guard they only ever run against a
 * database on localhost, and are skipped when none is reachable.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Client } from 'pg';

const remove = jest.fn().mockResolvedValue({ error: null });
jest.mock('@supabase/supabase-js', () => ({ createClient: () => ({ storage: { from: () => ({ remove }) } }) }));

import { snapshot, reset } from './test-user';

const url = process.env.DATABASE_URL || '';
const isLocal = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url);
const TEST = 'reset-target@srn-test.local';
const OTHER = 'bystander@srn-test.local';
let db: Client;
let available = false;

const id = () => `t-${Math.random().toString(36).slice(2)}-${Date.now()}`;
// Every row owned by the two test users, as stored, for exact before/after comparison.
const state = async () => {
  const users = (await db.query('SELECT * FROM "User" WHERE email = ANY($1) ORDER BY email', [[TEST, OTHER]])).rows;
  const ids = users.map(u => u.id);
  const out: Record<string, unknown[]> = { users };
  for (const [t, c] of [['Membership', 'userId'], ['ManualPayment', 'userId'], ['Payment', 'userId'], ['Notification', 'userId']]) {
    out[t] = (await db.query(`SELECT * FROM "${t}" WHERE "${c}" = ANY($1) ORDER BY id`, [ids])).rows;
  }
  out.Donation = (await db.query('SELECT d.* FROM "Donation" d JOIN "Payment" p ON p.id = d."paymentId" WHERE p."userId" = ANY($1) ORDER BY d.id', [ids])).rows;
  return JSON.stringify(out);
};
const userId = async (email: string) => (await db.query('SELECT id FROM "User" WHERE email = $1', [email])).rows[0]?.id as string | undefined;

beforeAll(async () => {
  process.env.TEST_USER_SNAPSHOT_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'test-user-'));
  process.env.SUPABASE_URL = 'https://storage.test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
  if (!isLocal) return;
  db = new Client({ connectionString: url, connectionTimeoutMillis: 3000 });
  try { await db.connect(); await db.query('SELECT 1 FROM "User" LIMIT 1'); available = true; }
  catch { console.warn('test-user reset tests skipped: no local Postgres with the Prisma schema'); }
});

beforeEach(async () => {
  if (!available) return;
  jest.spyOn(console, 'log').mockImplementation(() => {});
  remove.mockClear();
  await db.query('DELETE FROM "User" WHERE email = ANY($1)', [[TEST, OTHER]]);
  for (const email of [TEST, OTHER]) {
    const uid = id();
    await db.query('INSERT INTO "User" (id, email, "firstName", "lastName", phone, avatar, "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [uid, email, 'Original', 'Name', email === TEST ? '9000000101' : '9000000102', 'https://example.test/original.png', '2026-12-01 03:34:48.824']);
    await db.query(`INSERT INTO "ManualPayment" (id, "userId", amount, type, "utrNumber", status, "createdAt", "updatedAt") VALUES
      ($1, $2, 101, 'MEMBERSHIP', 'UTR-101', 'PENDING', '2026-12-01 03:34:49.322', '2026-12-01 03:34:49.322'),
      ($3, $2, 5100, 'DONATION', 'UTR-5100', 'REJECTED', '2026-12-01 03:31:33.611', '2026-12-01 03:32:57.475')`, [id(), uid, id()]);
  }
});

afterEach(async () => {
  jest.restoreAllMocks();
  if (available) await db.query('DELETE FROM "User" WHERE email = ANY($1)', [[TEST, OTHER]]);
  fs.rmSync(process.env.TEST_USER_SNAPSHOT_DIR!, { recursive: true, force: true });
  fs.mkdirSync(process.env.TEST_USER_SNAPSHOT_DIR!, { recursive: true });
});

afterAll(async () => { if (db) await db.end().catch(() => {}); });

const maybe = (name: string, fn: () => Promise<void>) => test(name, async () => { if (available) await fn(); });

maybe('restores every change exactly and leaves other users untouched', async () => {
  await snapshot(db, TEST);
  const before = await state();
  const uid = (await userId(TEST))!;
  const pending = (await db.query(`SELECT id FROM "ManualPayment" WHERE "userId" = $1 AND type = 'MEMBERSHIP'`, [uid])).rows[0].id;
  const donation = (await db.query(`SELECT id FROM "ManualPayment" WHERE "userId" = $1 AND type = 'DONATION'`, [uid])).rows[0].id;

  // Simulate test workflows: approval creates a membership, profile edits, deletions, new payments.
  const membership = id();
  await db.query(`INSERT INTO "Membership" (id, "userId", plan, "startDate", "endDate", status, "updatedAt") VALUES ($1, $2, 'PREMIUM', now(), now() + interval '3 years', 'ACTIVE', now())`, [membership, uid]);
  await db.query(`UPDATE "ManualPayment" SET status = 'APPROVED', "membershipId" = $1, "adminNote" = 'ok', "updatedAt" = now() WHERE id = $2`, [membership, pending]);
  await db.query('DELETE FROM "ManualPayment" WHERE id = $1', [donation]);
  await db.query(`UPDATE "User" SET "firstName" = 'Renamed', phone = '9111111111', avatar = 'https://example.test/new.png', "updatedAt" = now() WHERE id = $1`, [uid]);
  const payment = id();
  await db.query(`INSERT INTO "Payment" (id, "userId", amount, type, status, provider, "updatedAt") VALUES ($1, $2, 999, 'DONATION', 'SUCCESS', 'RAZORPAY', now())`, [payment, uid]);
  await db.query('INSERT INTO "Donation" (id, "paymentId", purpose) VALUES ($1, $2, $3)', [id(), payment, 'test']);
  await db.query(`INSERT INTO "Notification" (id, "userId", title, message, "updatedAt") VALUES ($1, $2, 'Approved', 'x', now())`, [id(), uid]);
  const during = await state();
  expect(during).not.toBe(before);

  const dry = await reset(db, TEST);
  expect(dry.applied).toBe(false);
  expect(dry.plan.join('\n')).toMatch(/Membership: delete 1/);
  expect(await state()).toBe(during);

  const applied = await reset(db, TEST, { apply: true });
  expect(applied.applied).toBe(true);
  expect(await state()).toBe(before);
  expect(remove).toHaveBeenCalledWith([`${membership}.png`]);

  expect((await reset(db, TEST)).plan).toEqual([]);
});

maybe('recreates the account and its records if the user was deleted during testing', async () => {
  await snapshot(db, TEST);
  const before = await state();
  await db.query('DELETE FROM "User" WHERE email = $1', [TEST]);
  await reset(db, TEST, { apply: true });
  expect(await state()).toBe(before);
});

maybe('refuses to overwrite an existing snapshot unless forced', async () => {
  await snapshot(db, TEST);
  await expect(snapshot(db, TEST)).rejects.toThrow(/already exists/);
  await expect(snapshot(db, TEST, { force: true })).resolves.toContain('reset-target@srn-test.local.json');
});

maybe('rolls back completely when a restore step fails', async () => {
  await snapshot(db, TEST);
  const uid = (await userId(TEST))!;
  await db.query(`UPDATE "User" SET "firstName" = 'Changed' WHERE id = $1`, [uid]);
  // Another account now holds the phone number the snapshot wants back, so the restore must fail.
  await db.query(`UPDATE "User" SET phone = NULL WHERE id = $1`, [uid]);
  await db.query(`UPDATE "User" SET phone = '9000000101' WHERE email = $1`, [OTHER]);
  const during = await state();
  await expect(reset(db, TEST, { apply: true })).rejects.toThrow();
  expect(await state()).toBe(during);
});

maybe('requires a snapshot and never touches other accounts', async () => {
  await expect(reset(db, OTHER)).rejects.toThrow(/No snapshot/);
});

test('only runs against a local database', () => {
  if (url && !isLocal) expect(available).toBe(false);
});
