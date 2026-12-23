#!/usr/bin/env node
// Generates SQL to create/update an admin (or editor/viewer) user with a
// PBKDF2-SHA256 salted password hash — the same format the Worker verifies.
// The password is read from an environment variable, never from argv/history
// in plain form if you export it in your shell session only.
//
// Usage:
//   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-long-password' \
//     node scripts/create-admin.mjs > /tmp/admin.sql
//   wrangler d1 execute dghs-hospital-directory --remote --file /tmp/admin.sql
// Optional: ADMIN_ROLE=admin|editor|viewer (default admin)
import { webcrypto } from 'node:crypto';

const email = process.env.ADMIN_EMAIL;
const password = process.env.ADMIN_PASSWORD;
const role = process.env.ADMIN_ROLE ?? 'admin';
if (!email || !password || password.length < 10 || !['admin', 'editor', 'viewer'].includes(role)) {
  console.error('Set ADMIN_EMAIL, ADMIN_PASSWORD (min 10 chars), optional ADMIN_ROLE=admin|editor|viewer');
  process.exit(1);
}
const salt = new Uint8Array(16);
webcrypto.getRandomValues(salt);
const key = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
const bits = await webcrypto.subtle.deriveBits(
  { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, key, 256);
const b64 = (bytes) => Buffer.from(bytes).toString('base64');
const hash = `pbkdf2$100000$${b64(salt)}$${b64(new Uint8Array(bits))}`;
const esc = (s) => s.replace(/'/g, "''");
console.log(
  `INSERT INTO users (email, password_hash, role) VALUES ('${esc(email.toLowerCase())}', '${hash}', '${role}')\n` +
  `ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, role = excluded.role, is_active = 1, updated_at = datetime('now');`);
