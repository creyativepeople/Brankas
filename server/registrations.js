// Pendaftaran online: form publik -> invoice otomatis -> dikirim ke peserta (via n8n).
// Tandai lunas -> kwitansi otomatis -> dikirim + minta n8n membuat akun LMS.
import { db, nowIso, tx, audit } from './db.js';
import { createDoc, getDoc, paidForInvoice, DocError } from './documents.js';
import { getCatalogItem } from './catalog.js';
import { getSettings } from './settings.js';
import { enqueueDocEvent, normalizeWa, displayWa, latestOutboxForDoc, docLink, canSend } from './outbox.js';
import { todayIso } from './format.js';
import { config } from './config.js';

export class RegError extends Error { constructor(m, status = 400) { super(m); this.status = status; } }

const str = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const EMAIL_RE = /^[^\s@<>"'(),;:]+@[^\s@<>"'(),;:]+\.[A-Za-z]{2,}$/;
const NAME_RE = /^[\p{L}][\p{L} .,'-]{1,119}$/u;

export function validateRegistration(input) {
  const o = input && typeof input === 'object' ? input : {};
  const r = {
    student_name: str(o.student_name, 120), parent_name: str(o.parent_name, 120), grade: str(o.grade, 60),
    whatsapp: normalizeWa(o.whatsapp), email: str(o.email, 120).toLowerCase(), address: str(o.address, 300),
    note: str(o.note, 500), catalog_id: Number(o.catalog_id) || 0, consent: o.consent === true,
  };
  const errors = {};
  if (!NAME_RE.test(r.student_name)) errors.student_name = 'Isi nama lengkap siswa (huruf saja).';
  if (r.parent_name && !NAME_RE.test(r.parent_name)) errors.parent_name = 'Nama orang tua/wali hanya boleh huruf.';
  if (!r.whatsapp) errors.whatsapp = 'Nomor WhatsApp tidak valid. Contoh: 0812 3456 7890.';
  if (!EMAIL_RE.test(r.email)) errors.email = 'Alamat email tidak valid.';
  if (!r.catalog_id) errors.catalog_id = 'Pilih program yang mau diikuti.';
  if (!r.consent) errors.consent = 'Centang persetujuan dulu ya.';
  return { data: r, errors };
}

export function createRegistration(input, { ipHash = '' } = {}) {
  const s = getSettings();
  if (!s.registration_open) throw new RegError('Pendaftaran online sedang ditutup. Hubungi admin ya.', 403);
  const { data: r, errors } = validateRegistration(input);
  if (Object.keys(errors).length) throw Object.assign(new RegError(Object.values(errors)[0]), { fields: errors });
  const item = getCatalogItem(r.catalog_id);
  if (!item || !item.active) throw Object.assign(new RegError('Program yang dipilih sudah tidak tersedia. Muat ulang halaman.'), { fields: { catalog_id: 'Pilih ulang program.' } });

  return tx(() => {
    const since = (ms) => new Date(Date.now() - ms).toISOString();
    // Kirim ulang form yang sama (double klik / refresh) -> kembalikan pendaftaran yang sudah ada.
    const dup = db.prepare(`SELECT r.* FROM registrations r JOIN documents d ON d.id = r.invoice_id
      WHERE r.whatsapp = ? AND r.catalog_id = ? AND r.student_name = ? COLLATE NOCASE AND r.created_at > ? AND d.voided_at IS NULL ORDER BY r.id DESC LIMIT 1`)
      .get(r.whatsapp, item.id, r.student_name, since(30 * 60e3));
    if (dup) return publicResult(dup, true);
    // Anti-spam: nomor WA yang sama & total pendaftar per hari dibatasi.
    if (db.prepare('SELECT COUNT(*) AS n FROM registrations WHERE whatsapp = ? AND created_at > ?').get(r.whatsapp, since(24 * 3600e3)).n >= 3) {
      throw new RegError('Nomor WhatsApp ini sudah mendaftar beberapa kali hari ini. Hubungi admin kalau perlu bantuan.', 429);
    }
    if (db.prepare('SELECT COUNT(*) AS n FROM registrations WHERE created_at > ?').get(since(24 * 3600e3)).n >= Number(s.registration_daily_cap || 50)) {
      throw new RegError('Kuota pendaftaran online hari ini sudah penuh. Coba lagi besok atau hubungi admin.', 429);
    }

    const today = todayIso(config.timezone);
    const inv = createDoc('invoice', {
      inv_date: today, bill_to: r.parent_name || r.student_name, student_name: r.student_name, grade: r.grade,
      program: item.program, package: item.package, whatsapp: displayWa(r.whatsapp), email: r.email, address: r.address,
      items: [{ desc: `Pembayaran Paket ${item.program}${item.package ? ' - ' + item.package : ''}`, qty: item.qty, unit: item.unit, price: item.price, discount: 0 }],
    }, null);
    const snapshot = { parent_name: r.parent_name, grade: r.grade, address: r.address, note: r.note, catalog: item, consent_at: nowIso() };
    const res = db.prepare(`INSERT INTO registrations (created_at, student_name, whatsapp, email, catalog_id, invoice_id, data, ip_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(nowIso(), r.student_name, r.whatsapp, r.email, item.id, inv.id, JSON.stringify(snapshot), ipHash);
    audit(null, 'registration', inv.id, `${r.student_name} / ${inv.number}`);
    if (s.auto_send) enqueueDocEvent('invoice.created', inv);
    return publicResult(db.prepare('SELECT * FROM registrations WHERE id = ?').get(Number(res.lastInsertRowid)), false);
  });
}

function publicResult(reg, duplicate) {
  const inv = getDoc(reg.invoice_id);
  const s = getSettings();
  return {
    duplicate, number: inv.number, amount: inv.amount, due_date: inv.fields.due_date, program: inv.fields.program, package: inv.fields.package,
    student_name: inv.student_name, link: docLink(inv.id).replace(config.publicUrl, ''),
    bank: { name: s.bank_name, account: s.bank_account, holder: s.bank_holder }, thanks: s.registration_thanks,
    sent: Boolean(s.auto_send), whatsapp: displayWa(reg.whatsapp), email: reg.email,
  };
}

// ---------- Admin ----------
export function markPaid(invoiceId, input, userId) {
  const o = input && typeof input === 'object' ? input : {};
  return tx(() => {
    const inv = getDoc(Number(invoiceId));
    if (!inv || inv.type !== 'invoice') throw new DocError('Invoice tidak ditemukan.', 404);
    if (inv.voided_at) throw new DocError('Invoice ini sudah dibatalkan.');
    const remaining = Math.max(0, inv.amount - paidForInvoice(inv.id));
    if (remaining <= 0) throw new DocError('Invoice ini sudah lunas.');
    const amount = o.amount == null || o.amount === '' ? remaining : Math.round(Number(String(o.amount).replace(/[^\d]/g, '')));
    if (!Number.isFinite(amount) || amount <= 0) throw new DocError('Jumlah pembayaran harus lebih dari 0.');
    if (amount > remaining) throw new DocError(`Jumlah melebihi sisa tagihan (${remaining.toLocaleString('id-ID')}).`);
    const kw = createDoc('kwitansi', {
      invoice_id: inv.id, kw_date: /^\d{4}-\d{2}-\d{2}$/.test(o.date || '') ? o.date : undefined, amount,
      pay_method: str(o.pay_method, 60) || undefined, payment_note: amount < remaining ? 'Pembayaran sebagian' : undefined,
    }, userId);
    const queued = o.send !== false && canSend(kw) ? enqueueDocEvent('payment.received', kw) : null;
    return { kwitansi: kw, invoice: getDoc(inv.id), queued: Boolean(queued) };
  });
}

function regOut(r) {
  const d = JSON.parse(r.data);
  const inv = r.invoice_id ? getDoc(r.invoice_id) : null;
  const paid = inv ? paidForInvoice(inv.id) : 0;
  const lastKw = inv ? db.prepare("SELECT id FROM documents WHERE type='kwitansi' AND invoice_id = ? AND voided_at IS NULL ORDER BY id DESC LIMIT 1").get(inv.id) : null;
  return {
    id: r.id, created_at: r.created_at, student_name: r.student_name, parent_name: d.parent_name, grade: d.grade, note: d.note,
    whatsapp: displayWa(r.whatsapp), email: r.email, program: d.catalog?.program || '', package: d.catalog?.package || '',
    invoice: inv && { id: inv.id, number: inv.number, amount: inv.amount, status: inv.voided_at ? 'VOID' : inv.status, paid, remaining: Math.max(0, inv.amount - paid), due_date: inv.fields.due_date },
    kwitansi_id: lastKw ? lastKw.id : null,
    notif: inv ? latestOutboxForDoc(lastKw ? lastKw.id : inv.id) : null,
    account: { status: r.account_status, username: r.account_username, note: r.account_note },
  };
}

export function listRegistrations({ q = '', status = '', limit = 50, offset = 0 } = {}) {
  const where = [];
  const args = [];
  if (q) {
    const like = '%' + String(q).slice(0, 80).replace(/[\\%_]/g, (c) => '\\' + c) + '%';
    where.push("(r.student_name LIKE ? ESCAPE '\\' OR r.email LIKE ? ESCAPE '\\' OR r.whatsapp LIKE ? ESCAPE '\\' OR d.number LIKE ? ESCAPE '\\')");
    args.push(like, like, '%' + String(q).replace(/[^\d]/g, '').replace(/^0/, '') + '%', like);
  }
  if (status === 'UNPAID') where.push("d.voided_at IS NULL AND d.status != 'PAID'");
  else if (status === 'PAID') where.push("d.voided_at IS NULL AND d.status = 'PAID'");
  else if (status === 'ACCOUNT') where.push("d.status = 'PAID' AND r.account_status != 'CREATED'");
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const from = 'FROM registrations r LEFT JOIN documents d ON d.id = r.invoice_id';
  const total = db.prepare(`SELECT COUNT(*) AS n ${from} ${w}`).get(...args).n;
  const rows = db.prepare(`SELECT r.* ${from} ${w} ORDER BY r.id DESC LIMIT ? OFFSET ?`).all(...args, Math.min(Number(limit) || 50, 200), Math.max(Number(offset) || 0, 0));
  return { total, items: rows.map(regOut) };
}

export function registrationCounts() {
  return db.prepare(`SELECT COUNT(*) AS total,
    COUNT(CASE WHEN d.voided_at IS NULL AND d.status != 'PAID' THEN 1 END) AS unpaid,
    COUNT(CASE WHEN substr(r.created_at,1,10) = ? THEN 1 END) AS today
    FROM registrations r LEFT JOIN documents d ON d.id = r.invoice_id`).get(new Date().toISOString().slice(0, 10));
}

export function setAccountStatus(id, input) {
  const status = ['CREATED', 'MANUAL', 'NONE'].includes(String(input?.status || '').toUpperCase()) ? String(input.status).toUpperCase() : null;
  if (!status) throw new RegError('Status akun tidak valid.');
  const r = db.prepare('UPDATE registrations SET account_status = ?, account_username = ?, account_note = ? WHERE id = ?')
    .run(status, str(input.username, 120), str(input.note, 300), Number(id) || 0);
  if (!r.changes) throw new RegError('Pendaftar tidak ditemukan.', 404);
  return regOut(db.prepare('SELECT * FROM registrations WHERE id = ?').get(Number(id)));
}
