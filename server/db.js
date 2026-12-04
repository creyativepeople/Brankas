import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

fs.mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
export const dbPath = path.join(config.dataDir, 'creyativepay.sqlite');
export const db = new DatabaseSync(dbPath);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS assets (
  name TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS students (
  student_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_students_name ON students(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('invoice', 'kwitansi')),
  number TEXT NOT NULL UNIQUE,
  seq INTEGER NOT NULL,
  seq_year INTEGER NOT NULL,
  doc_date TEXT NOT NULL,
  status TEXT NOT NULL,
  student_name TEXT NOT NULL DEFAULT '',
  student_id TEXT NOT NULL DEFAULT '',
  party TEXT NOT NULL DEFAULT '',
  program TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL DEFAULT 0,
  invoice_id INTEGER REFERENCES documents(id),
  data TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  voided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_docs_type_date ON documents(type, doc_date);
CREATE INDEX IF NOT EXISTS idx_docs_invoice ON documents(invoice_id);

-- Katalog program & harga untuk form pendaftaran publik
CREATE TABLE IF NOT EXISTS catalog (
  id INTEGER PRIMARY KEY,
  program TEXT NOT NULL,
  package TEXT NOT NULL DEFAULT '',
  qty REAL NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT 'sesi',
  price INTEGER NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Pendaftaran dari form publik
CREATE TABLE IF NOT EXISTS registrations (
  id INTEGER PRIMARY KEY,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'INVOICED',
  student_name TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  catalog_id INTEGER,
  invoice_id INTEGER REFERENCES documents(id),
  data TEXT NOT NULL,
  account_status TEXT NOT NULL DEFAULT 'NONE',
  account_username TEXT NOT NULL DEFAULT '',
  account_note TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_reg_created ON registrations(created_at);
CREATE INDEX IF NOT EXISTS idx_reg_wa ON registrations(whatsapp, created_at);
CREATE INDEX IF NOT EXISTS idx_reg_invoice ON registrations(invoice_id);

-- Link publik (rahasia) untuk melihat dokumen tanpa login
CREATE TABLE IF NOT EXISTS doc_links (
  doc_id INTEGER PRIMARY KEY REFERENCES documents(id),
  token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

-- Antrian event ke n8n (kirim WhatsApp/email, buat akun LMS), dengan retry
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY,
  event TEXT NOT NULL,
  doc_id INTEGER,
  registration_id INTEGER,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  result TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_outbox_due ON outbox(status, next_at);
CREATE INDEX IF NOT EXISTS idx_outbox_doc ON outbox(doc_id);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  user_id INTEGER,
  action TEXT NOT NULL,
  doc_id INTEGER,
  detail TEXT
);
`);

export const nowIso = () => new Date().toISOString();

// Transaksi; boleh bersarang (yang dalam ikut transaksi luar).
let txDepth = 0;
export function tx(fn) {
  if (txDepth > 0) { txDepth++; try { return fn(); } finally { txDepth--; } }
  db.exec('BEGIN IMMEDIATE');
  txDepth = 1;
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    txDepth = 0;
  }
}

// Token acak aman (Web Crypto: tersedia di Node 22 dan browser).
export function randomToken(bytes = 24) {
  const u = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(u);
  let s = '';
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function audit(userId, action, docId = null, detail = null) {
  db.prepare('INSERT INTO audit_log (at, user_id, action, doc_id, detail) VALUES (?, ?, ?, ?, ?)')
    .run(nowIso(), userId ?? null, action, docId, detail == null ? null : String(detail).slice(0, 500));
}
