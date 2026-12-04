import { db, nowIso } from './db.js';

// Nilai bawaan. Data sensitif (rekening, nama staf) sengaja kosong: diisi admin di menu Pengaturan,
// supaya tidak pernah tersimpan di repository.
export const DEFAULT_SETTINGS = {
  company_name: 'Creya Edu',
  brand_title: 'CREYA EDU',
  tagline: 'Learning in a Creative Way',
  website: 'www.creyaedu.com',
  email: '',
  service_line: 'Online, Offline Cabang, dan Home Visit',
  bank_name: '',
  bank_account: '',
  bank_holder: '',
  signer_name: '',
  signer_title: 'Direktur Utama',
  admin_finance: '',
  kw_created_by: 'Admin Creya Edu',
  default_pay_method: 'Transfer Bank',
  due_days: 7,
  invoice_format: 'INV/CE/{YYYY}/{SEQ}',
  kwitansi_format: 'KW/CREYAEDU/{SEQ}/{MM}/{YYYY}',
  student_id_format: 'CE-SIS-{SEQ}',
  invoice_notes: [
    'Invoice ini diterbitkan sebagai tagihan resmi layanan Creya Edu dan wajib dibayarkan sesuai tanggal jatuh tempo.',
    'Bukti pembayaran wajib dikirim melalui WhatsApp/email resmi Creya Edu untuk proses validasi.',
  ].join('\n'),
  kwitansi_note: 'Receipt ini merupakan bukti pembayaran yang sah setelah pembayaran terverifikasi oleh Creya Edu. Pembayaran tunduk pada Syarat dan Ketentuan serta Kebijakan Refund & Reschedule Creya Edu. Simpan receipt ini untuk keperluan administrasi dan konfirmasi pembayaran. Pembayaran hanya dilakukan melalui kanal atau rekening resmi yang diinformasikan oleh Creya Edu.',
  kwitansi_payment_note: 'Pembayaran Paket Belajar',
  // Pendaftaran online & notifikasi
  registration_open: false,
  admin_notify_email: '',
  registration_daily_cap: 50,
  registration_intro: 'Isi data di bawah ini. Invoice akan langsung dikirim ke WhatsApp dan email kamu.',
  registration_thanks: 'Terima kasih sudah mendaftar! Silakan transfer sesuai invoice. Setelah pembayaran kami verifikasi, kwitansi dan info akun belajar akan dikirim ke WhatsApp dan email kamu.',
  auto_send: true,
};

const LIMITS = {
  company_name: 80, brand_title: 80, tagline: 120, website: 120, email: 120, service_line: 160,
  bank_name: 60, bank_account: 40, bank_holder: 120, signer_name: 120, signer_title: 80,
  admin_finance: 120, kw_created_by: 120, default_pay_method: 60,
  invoice_format: 60, kwitansi_format: 60, student_id_format: 40,
  invoice_notes: 2000, kwitansi_note: 2000, kwitansi_payment_note: 200,
  admin_notify_email: 120, registration_intro: 600, registration_thanks: 800,
};
const BOOL_KEYS = ['registration_open', 'auto_send'];
const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

export function getSettings() {
  const out = { ...DEFAULT_SETTINGS };
  for (const row of db.prepare('SELECT key, value FROM settings').all()) {
    if (row.key in DEFAULT_SETTINGS) {
      try { out[row.key] = JSON.parse(row.value); } catch { /* abaikan nilai rusak */ }
    }
  }
  return out;
}

export function saveSettings(input) {
  const errors = [];
  const clean = {};
  for (const [key, max] of Object.entries(LIMITS)) {
    if (!(key in input)) continue;
    const v = String(input[key] ?? '').replace(/\r\n/g, '\n').trim();
    if (v.length > max) { errors.push(`${key} terlalu panjang (maks ${max} karakter).`); continue; }
    clean[key] = v;
  }
  if ('due_days' in input) {
    const d = Number(input.due_days);
    if (!Number.isInteger(d) || d < 0 || d > 365) errors.push('Jatuh tempo default harus 0-365 hari.');
    else clean.due_days = d;
  }
  for (const k of BOOL_KEYS) if (k in input) clean[k] = input[k] === true || input[k] === 'true' || input[k] === 1;
  if ('registration_daily_cap' in input) {
    const d = Number(input.registration_daily_cap);
    if (!Number.isInteger(d) || d < 1 || d > 1000) errors.push('Batas pendaftar per hari harus 1-1000.');
    else clean.registration_daily_cap = d;
  }
  for (const k of ['admin_notify_email', 'email']) {
    if (clean[k] && !EMAIL_RE.test(clean[k])) errors.push(`Format email ${k === 'email' ? 'resmi' : 'notifikasi admin'} tidak valid.`);
  }
  for (const k of ['invoice_format', 'kwitansi_format', 'student_id_format']) {
    if (clean[k] != null && !clean[k].includes('{SEQ}')) errors.push(`Format ${k} wajib memuat {SEQ}.`);
  }
  if (errors.length) return { errors };
  const stmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(clean)) stmt.run(k, JSON.stringify(v));
  return { settings: getSettings() };
}

// ---- Aset branding (logo, tanda tangan, stempel) disimpan di SQLite ----
export const ASSET_NAMES = ['logo', 'signature', 'stamp'];
const MAX_ASSET_BYTES = 1024 * 1024;

function sniffImage(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function saveAsset(name, dataUrl) {
  if (!ASSET_NAMES.includes(name)) return { error: 'Jenis gambar tidak dikenal.' };
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return { error: 'Format gambar harus PNG, JPG, atau WEBP.' };
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > MAX_ASSET_BYTES) return { error: 'Ukuran gambar maksimal 1 MB.' };
  const mime = sniffImage(buf); // percaya isi file, bukan label dari browser
  if (!mime) return { error: 'File bukan gambar yang valid.' };
  db.prepare(`INSERT INTO assets (name, mime, data, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at`)
    .run(name, mime, buf, nowIso());
  return { ok: true };
}

export function getAsset(name) {
  return db.prepare('SELECT mime, data, updated_at FROM assets WHERE name = ?').get(name) || null;
}

export function deleteAsset(name) {
  db.prepare('DELETE FROM assets WHERE name = ?').run(name);
}

export function assetVersions() {
  const out = {};
  for (const r of db.prepare('SELECT name, updated_at FROM assets').all()) out[r.name] = r.updated_at;
  return out;
}
