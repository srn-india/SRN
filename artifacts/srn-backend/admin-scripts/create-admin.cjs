#!/usr/bin/env node
/**
 * Creates an admin account, or makes an existing account an admin, with a password you type.
 * The password is read with hidden input, checked twice, hashed with bcrypt (as the login
 * does) and never printed or saved anywhere else.
 *
 *   cd artifacts/srn-backend
 *   node admin-scripts/create-admin.cjs admin.secure@srn-india.org
 *
 * Uses DATABASE_URL from .env (through the session pooler, port 5432).
 */
const crypto = require('crypto');
const readline = require('readline');
require('dotenv').config({ quiet: true });
const bcrypt = require('bcrypt');
const { Pool } = require('pg');

const MIN_LENGTH = 12;

const ask = (question, hidden = false) => new Promise(resolve => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) rl._writeToOutput = text => { if (text.startsWith(question)) rl.output.write(question); };
  rl.question(question, answer => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(answer); });
});

const strongEnough = p => p.length >= MIN_LENGTH && /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9]/.test(p);

(async () => {
  const email = (process.argv[2] || await ask('Admin email: ')).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('That is not a valid email address.');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set (run this from artifacts/srn-backend).');

  const pool = new Pool({ connectionString: process.env.DATABASE_URL.replace(':6543/', ':5432/').replace('?pgbouncer=true', '') });
  try {
    const existing = (await pool.query('SELECT id, "firstName", "lastName", role FROM "User" WHERE lower(email) = $1', [email])).rows[0];
    if (existing) {
      console.log(`An account already exists for ${email}: ${existing.firstName} ${existing.lastName} (${existing.role}).`);
      if ((await ask('Make it an ADMIN and set a new password? Type "yes" to continue: ')).trim().toLowerCase() !== 'yes') {
        console.log('Nothing changed.'); return;
      }
    }

    console.log(`Password rules: at least ${MIN_LENGTH} characters, with upper- and lower-case letters, a number and a symbol.`);
    const password = await ask('New password (hidden): ', true);
    if (!strongEnough(password)) throw new Error('Password is too weak. Nothing changed.');
    if (password !== await ask('Type it again (hidden): ', true)) throw new Error('The two passwords differ. Nothing changed.');
    const hash = await bcrypt.hash(password, 10);

    if (existing) {
      await pool.query(`UPDATE "User" SET password = $1, role = 'ADMIN', "isVerified" = true, "isActive" = true, provider = 'LOCAL', "otpCode" = NULL, "otpExpires" = NULL, "updatedAt" = now() WHERE id = $2`, [hash, existing.id]);
      console.log(`Done: ${email} is an ADMIN with the new password.`);
    } else {
      const firstName = (await ask('First name [Admin]: ')).trim() || 'Admin';
      const lastName = (await ask('Last name [SRN]: ')).trim() || 'SRN';
      await pool.query(`INSERT INTO "User" (id, "firstName", "lastName", email, password, role, provider, "isVerified", "isActive", "createdAt", "updatedAt")
                        VALUES ($1, $2, $3, $4, $5, 'ADMIN', 'LOCAL', true, true, now(), now())`, [crypto.randomUUID(), firstName, lastName, email, hash]);
      console.log(`Done: created the ADMIN account ${email}.`);
    }
    console.log('Log in on the website with this email and password.');
  } finally {
    await pool.end();
  }
})().catch(err => { console.error('Error:', err.message); process.exit(1); });
