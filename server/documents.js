import { db, nowIso, tx, audit } from './db.js';
import { getSettings } from './settings.js';
import { todayIso } from './format.js';
import { config } from './config.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_MONEY = 1e12;

export const INVOICE_STATUS = ['UNPAID', 'PARTIAL', 'PAID'];

// Spesifikasi field: [tipe, batas]. Dipakai untuk validasi input form & hasil AI.
const INVOICE_FIELDS = {
  inv_number: ['str', 40], inv_date: ['date'], due_date: ['date'], status: ['enum', INVOICE_STATUS],
  pay_method: ['str', 60], admin_finance: ['str', 120], bill_to: ['str', 120], student_id: ['str', 40],
  student_name: ['str', 120], grade: ['str', 60], program: ['str', 160], curriculum: ['str', 80],
  package: ['str', 80], period: ['str', 120], whatsapp: ['str', 60], email: ['str', 120],
  address: ['str', 300], npwp: ['str', 60], items: ['items'], extra_discount: ['money'],
  pph23: ['bool'], notes: ['str', 1000], payment_code: ['str', 60],
};

const KWITANSI_FIELDS = {
  kw_number: ['str', 40], kw_date: ['date'], invoice_ref: ['str', 40], invoice_id: ['id'],
  pay_method: ['str', 60], created_by: ['str', 120], amount: ['money'], received_from: ['str', 120],
  student_name: ['str', 120], student_id: ['str', 40], program_package: ['str', 240], period: ['str', 120],
  payment_note: ['str', 200],
};

export const FIELD_SPECS = { invoice: INVOICE_FIELDS, kwitansi: KWITANSI_FIELDS };

function toMoney(v) {
  if (typeof v === 'string') v = v.replace(/[^\d-]/g, '');
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 && n <= MAX_MONEY ? n : null;
}

function cleanStr(v, max) {
  return String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\r\n/g, '\n').trim().slice(0, max);
}

function cleanItems(v) {
  if (!Array.isArray(v)) return null;
  return v.slice(0, 20).map((it) => {
    const o = it && typeof it === 'object' ? it : {};
    const qty = Number(o.qty);
    return {
      desc: cleanStr(o.desc, 300),
      qty: Number.isFinite(qty) && qty >= 0 && qty <= 100000 ? Math.round(qty * 100) / 100 : 1,
      unit: cleanStr(o.unit, 20),
      price: toMoney(o.price) ?? 0,
      discount: toMoney(o.discount) ?? 0,
    };
  }).filter((it) => it.desc || it.price);
}

// Bersihkan satu objek field sesuai spesifikasi. partial=true -> hanya field yang ada & valid (untuk hasil AI).
export function cleanFields(type, input, { partial = false } = {}) {
  const spec = FIELD_SPECS[type];
  const out = {};
  const src = input && typeof input === 'object' ? input : {};
  for (const [key, [kind, arg]] of Object.entries(spec)) {
    if (!(key in src)) { if (partial) continue; }
    const v = src[key];
    let c;
    switch (kind) {
      case 'str': c = cleanStr(v, arg); break;
      case 'date': c = DATE_RE.test(String(v || '')) ? String(v) : ''; break;
      case 'enum': c = arg.includes(String(v || '').toUpperCase()) ? String(v).toUpperCase() : (partial ? null : arg[0]); break;
      case 'money': c = toMoney(v) ?? (partial ? null : 0); break;
      case 'bool': c = v === true || v === 'true' || v === 1 || v === '1'; break;
      case 'id': { const n = Number(v); c = Number.isInteger(n) && n > 0 ? n : null; break; }
      case 'items': c = cleanItems(v) ?? (partial ? null : []); break;
      default: c = null;
    }
    if (partial && (c === null || c === '' || (Array.isArray(c) && !c.length))) continue;
    out[key] = c;
  }
  return out;
}

export function calcInvoice(f) {
  const items = (f.items || []).map((it) => ({ ...it, subtotal: Math.max(0, Math.round(it.qty * it.price) - it.discount) }));
  const subtotal = items.reduce((s, it) => s + it.subtotal, 0);
  const extra = Math.min(f.extra_discount || 0, subtotal);
  const dpp = subtotal - extra;
  const pph = f.pph23 ? Math.round(dpp * 0.02) : 0;
  return { items, subtotal, extra_discount: extra, dpp, pph, total: dpp - pph };
}

// ---------- Penomoran otomatis ----------
function formatNumber(fmt, seq, dateIso) {
  const [y, m] = dateIso.split('-');
  return fmt.replace(/\{YYYY\}/g, y).replace(/\{YY\}/g, y.slice(2)).replace(/\{MM\}/g, m).replace(/\{SEQ\}/g, String(seq).padStart(4, '0'));
}

function nextSeq(type, year) {
  const r = db.prepare('SELECT MAX(seq) AS m FROM documents WHERE type = ? AND seq_year = ?').get(type, year);
  return (r.m || 0) + 1;
}

export function suggestNumber(type, dateIso) {
  const s = getSettings();
  const d = DATE_RE.test(dateIso || '') ? dateIso : todayIso(config.timezone);
  const seq = nextSeq(type, +d.slice(0, 4));
  return { number: formatNumber(type === 'invoice' ? s.invoice_format : s.kwitansi_format, seq, d), seq };
}

export function suggestStudentId() {
  const s = getSettings();
  const fmt = s.student_id_format;
  const [pre, post] = fmt.split('{SEQ}');
  let max = 0;
  for (const r of db.prepare('SELECT student_id FROM students UNION SELECT student_id FROM documents').all()) {
    const id = r.student_id || '';
    if (id.startsWith(pre) && id.endsWith(post)) {
      const n = parseInt(id.slice(pre.length, id.length - post.length), 10);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return pre + String(max + 1).padStart(4, '0') + post;
}

// ---------- Siswa (memori otomatis dari dokumen) ----------
const STUDENT_KEYS = ['bill_to', 'grade', 'program', 'curriculum', 'package', 'whatsapp', 'email', 'address', 'npwp'];

function upsertStudent(f) {
  if (!f.student_id || !f.student_name) return;
  const prev = db.prepare('SELECT data FROM students WHERE student_id = ?').get(f.student_id);
  const data = prev ? JSON.parse(prev.data) : {};
  for (const k of STUDENT_KEYS) if (f[k]) data[k] = f[k];
  db.prepare(`INSERT INTO students (student_id, name, data, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(student_id) DO UPDATE SET name = excluded.name, data = excluded.data, updated_at = excluded.updated_at`)
    .run(f.student_id, f.student_name, JSON.stringify(data), nowIso());
}

export function listStudents() {
  return db.prepare('SELECT student_id, name, data FROM students ORDER BY updated_at DESC LIMIT 1000').all()
    .map((r) => ({ student_id: r.student_id, name: r.name, ...JSON.parse(r.data) }));
}

export function findStudentByName(name) {
  const r = db.prepare('SELECT student_id, name, data FROM students WHERE name = ? COLLATE NOCASE ORDER BY updated_at DESC LIMIT 1').get(String(name || '').trim());
  return r ? { student_id: r.student_id, name: r.name, ...JSON.parse(r.data) } : null;
}

// ---------- Dokumen ----------
function rowToDoc(r) {
  if (!r) return null;
  return {
    id: r.id, type: r.type, number: r.number, doc_date: r.doc_date, status: r.status,
    student_name: r.student_name, student_id: r.student_id, party: r.party, program: r.program,
    amount: r.amount, invoice_id: r.invoice_id, created_at: r.created_at, updated_at: r.updated_at,
    voided_at: r.voided_at, fields: JSON.parse(r.data),
  };
}

export function getDoc(id) {
  return rowToDoc(db.prepare('SELECT * FROM documents WHERE id = ?').get(id));
}

export function getInvoiceByNumber(number) {
  return rowToDoc(db.prepare("SELECT * FROM documents WHERE type = 'invoice' AND number = ? COLLATE NOCASE").get(String(number || '').trim()));
}

export function paidForInvoice(invoiceId, exceptId = 0) {
  return db.prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM documents WHERE type = 'kwitansi' AND invoice_id = ? AND voided_at IS NULL AND id != ?")
    .get(invoiceId, exceptId).s;
}

function refreshInvoiceStatus(invoiceId) {
  if (!invoiceId) return;
  const inv = getDoc(invoiceId);
  if (!inv || inv.voided_at) return;
  const paid = paidForInvoice(invoiceId);
  const status = paid >= inv.amount && inv.amount > 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID';
  const fields = { ...inv.fields, status };
  db.prepare('UPDATE documents SET status = ?, data = ?, updated_at = ? WHERE id = ?').run(status, JSON.stringify(fields), nowIso(), invoiceId);
}

export class DocError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

// Lengkapi & validasi field sebelum disimpan. Mengembalikan baris siap simpan.
function prepare(type, raw, existing) {
  const s = getSettings();
  const f = cleanFields(type, raw);
  const today = todayIso(config.timezone);
  if (type === 'invoice') {
    f.inv_date ||= today;
    if (!f.due_date) {
      const d = new Date(f.inv_date + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() + Number(s.due_days || 0));
      f.due_date = d.toISOString().slice(0, 10);
    }
    if (!f.student_name) throw new DocError('Nama siswa wajib diisi.');
    if (!f.items.length) throw new DocError('Isi minimal satu baris rincian tagihan.');
    f.student_id ||= (findStudentByName(f.student_name)?.student_id || suggestStudentId());
    f.pay_method ||= s.default_pay_method;
    f.admin_finance ||= s.admin_finance;
    f.payment_code ||= f.student_id;
    const c = calcInvoice(f);
    if (c.total <= 0) throw new DocError('Total tagihan harus lebih dari 0.');
    return {
      fields: f, number: f.inv_number, date: f.inv_date, status: existing ? f.status : (f.status || 'UNPAID'),
      student_name: f.student_name, student_id: f.student_id, party: f.bill_to || f.student_name,
      program: f.program, amount: c.total, invoice_id: null,
    };
  }
  // kwitansi
  f.kw_date ||= today;
  let invoice = null;
  if (f.invoice_id) invoice = getDoc(f.invoice_id);
  if (!invoice && f.invoice_ref) invoice = getInvoiceByNumber(f.invoice_ref);
  if (f.invoice_ref && !invoice) throw new DocError(`Invoice ${f.invoice_ref} tidak ditemukan. Kosongkan kolom No. Invoice kalau kwitansi ini tanpa invoice.`);
  if (invoice && invoice.type !== 'invoice') throw new DocError('Referensi invoice tidak valid.');
  if (invoice && invoice.voided_at) throw new DocError('Invoice yang dirujuk sudah dibatalkan.');
  if (invoice) {
    const fi = invoice.fields;
    f.invoice_id = invoice.id;
    f.invoice_ref = invoice.number;
    f.student_name ||= fi.student_name;
    f.student_id ||= fi.student_id;
    f.received_from ||= fi.bill_to || fi.student_name;
    f.period ||= fi.period;
    f.program_package ||= [fi.program, fi.package ? 'Paket ' + fi.package : ''].filter(Boolean).join(' - ');
    if (!f.amount) f.amount = Math.max(0, invoice.amount - paidForInvoice(invoice.id, existing?.id || 0));
  } else {
    f.invoice_id = null;
  }
  if (!f.student_name) throw new DocError('Nama siswa wajib diisi.');
  if (!f.amount || f.amount <= 0) throw new DocError('Jumlah pembayaran harus lebih dari 0.');
  f.received_from ||= f.student_name;
  f.pay_method ||= 'Transfer';
  f.created_by ||= s.kw_created_by;
  f.payment_note ||= s.kwitansi_payment_note;
  return {
    fields: f, number: f.kw_number, date: f.kw_date, status: 'LUNAS',
    student_name: f.student_name, student_id: f.student_id || '', party: f.received_from,
    program: f.program_package, amount: f.amount, invoice_id: f.invoice_id,
  };
}

// Pratinjau tanpa menyimpan: jalankan validasi yang sama, nomor diisi perkiraan.
export function previewDoc(type, raw, existingId) {
  const existing = existingId ? getDoc(existingId) : null;
  const p = prepare(type, raw, existing);
  const number = p.number || existing?.number || suggestNumber(type, p.date).number;
  p.fields[type === 'invoice' ? 'inv_number' : 'kw_number'] = number;
  return { id: 0, type, number, doc_date: p.date, status: p.status, amount: p.amount, voided_at: null, fields: p.fields };
}

export function createDoc(type, raw, userId) {
  return tx(() => {
    const p = prepare(type, raw, null);
    const year = +p.date.slice(0, 4);
    const seq = nextSeq(type, year);
    if (!p.number) {
      const s = getSettings();
      p.number = formatNumber(type === 'invoice' ? s.invoice_format : s.kwitansi_format, seq, p.date);
    }
    if (db.prepare('SELECT 1 FROM documents WHERE number = ?').get(p.number)) {
      throw new DocError(`Nomor ${p.number} sudah dipakai. Kosongkan kolom nomor supaya dibuat otomatis.`, 409);
    }
    p.fields[type === 'invoice' ? 'inv_number' : 'kw_number'] = p.number;
    const now = nowIso();
    const r = db.prepare(`INSERT INTO documents (type, number, seq, seq_year, doc_date, status, student_name, student_id, party, program, amount, invoice_id, data, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(type, p.number, seq, year, p.date, p.status, p.student_name, p.student_id, p.party, p.program, p.amount, p.invoice_id, JSON.stringify(p.fields), userId, now, now);
    const id = Number(r.lastInsertRowid);
    if (type === 'invoice') upsertStudent(p.fields);
    refreshInvoiceStatus(p.invoice_id);
    audit(userId, 'create', id, p.number);
    return getDoc(id);
  });
}

export function updateDoc(id, raw, userId) {
  return tx(() => {
    const existing = getDoc(id);
    if (!existing) throw new DocError('Dokumen tidak ditemukan.', 404);
    if (existing.voided_at) throw new DocError('Dokumen yang sudah dibatalkan tidak bisa diubah.');
    const p = prepare(existing.type, raw, existing);
    p.number ||= existing.number;
    if (p.number !== existing.number && db.prepare('SELECT 1 FROM documents WHERE number = ? AND id != ?').get(p.number, id)) {
      throw new DocError(`Nomor ${p.number} sudah dipakai dokumen lain.`, 409);
    }
    p.fields[existing.type === 'invoice' ? 'inv_number' : 'kw_number'] = p.number;
    db.prepare(`UPDATE documents SET number = ?, doc_date = ?, status = ?, student_name = ?, student_id = ?, party = ?, program = ?, amount = ?, invoice_id = ?, data = ?, updated_at = ? WHERE id = ?`)
      .run(p.number, p.date, p.status, p.student_name, p.student_id, p.party, p.program, p.amount, p.invoice_id, JSON.stringify(p.fields), nowIso(), id);
    if (existing.type === 'invoice') {
      upsertStudent(p.fields);
      if (paidForInvoice(id) > 0) refreshInvoiceStatus(id);
    } else {
      refreshInvoiceStatus(existing.invoice_id);
      if (p.invoice_id !== existing.invoice_id) refreshInvoiceStatus(p.invoice_id);
    }
    audit(userId, 'update', id, p.number);
    return getDoc(id);
  });
}

export function voidDoc(id, userId, reason) {
  return tx(() => {
    const d = getDoc(id);
    if (!d) throw new DocError('Dokumen tidak ditemukan.', 404);
    if (d.voided_at) return d;
    if (d.type === 'invoice' && paidForInvoice(id) > 0) {
      throw new DocError('Invoice ini sudah punya kwitansi. Batalkan kwitansinya dulu.');
    }
    db.prepare("UPDATE documents SET voided_at = ?, status = 'VOID', updated_at = ? WHERE id = ?").run(nowIso(), nowIso(), id);
    if (d.type === 'kwitansi') refreshInvoiceStatus(d.invoice_id);
    audit(userId, 'void', id, `${d.number}${reason ? ' - ' + reason : ''}`);
    return getDoc(id);
  });
}

export function listDocs({ type, month, q, status, limit = 50, offset = 0 }) {
  const where = [];
  const args = [];
  if (type === 'invoice' || type === 'kwitansi') { where.push('type = ?'); args.push(type); }
  if (/^\d{4}-\d{2}$/.test(month || '')) { where.push('substr(doc_date, 1, 7) = ?'); args.push(month); }
  if (status === 'VOID') where.push('voided_at IS NOT NULL');
  else if (status) { where.push('status = ? AND voided_at IS NULL'); args.push(String(status).toUpperCase()); }
  if (q) {
    where.push("(number LIKE ? ESCAPE '\\' OR student_name LIKE ? ESCAPE '\\' OR party LIKE ? ESCAPE '\\' OR student_id LIKE ? ESCAPE '\\')");
    const like = '%' + String(q).slice(0, 80).replace(/[\\%_]/g, (c) => '\\' + c) + '%';
    args.push(like, like, like, like);
  }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = db.prepare(`SELECT COUNT(*) AS n FROM documents ${w}`).get(...args).n;
  const lim = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const off = Math.max(Number(offset) || 0, 0);
  const rows = db.prepare(`SELECT * FROM documents ${w} ORDER BY doc_date DESC, id DESC LIMIT ? OFFSET ?`).all(...args, lim, off);
  return { total, items: rows.map(rowToDoc) };
}

export function openInvoices() {
  return db.prepare("SELECT * FROM documents WHERE type = 'invoice' AND voided_at IS NULL AND status != 'PAID' ORDER BY doc_date DESC, id DESC LIMIT 300")
    .all().map((r) => { const d = rowToDoc(r); d.paid = paidForInvoice(d.id); d.remaining = Math.max(0, d.amount - d.paid); return d; });
}

// ---------- Statistik dashboard ----------
export function stats(month) {
  const m = /^\d{4}-\d{2}$/.test(month || '') ? month : todayIso(config.timezone).slice(0, 7);
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const live = 'voided_at IS NULL';
  const invMonth = one(`SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS s FROM documents WHERE type='invoice' AND ${live} AND substr(doc_date,1,7)=?`, m);
  const kwMonth = one(`SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS s FROM documents WHERE type='kwitansi' AND ${live} AND substr(doc_date,1,7)=?`, m);
  const invAll = one(`SELECT COUNT(*) AS n FROM documents WHERE type='invoice' AND ${live}`);
  const kwAll = one(`SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS s FROM documents WHERE type='kwitansi' AND ${live}`);
  const outstanding = one(`SELECT COUNT(*) AS n, COALESCE(SUM(i.amount - COALESCE((SELECT SUM(k.amount) FROM documents k WHERE k.type='kwitansi' AND k.invoice_id=i.id AND k.voided_at IS NULL),0)),0) AS s
    FROM documents i WHERE i.type='invoice' AND i.voided_at IS NULL AND i.status != 'PAID'`);
  const overdue = one(`SELECT COUNT(*) AS n FROM documents WHERE type='invoice' AND ${live} AND status != 'PAID' AND json_extract(data,'$.due_date') < ?`, todayIso(config.timezone));
  const prevMonth = (() => { const [y, mm] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mm - 2, 1)); return d.toISOString().slice(0, 7); })();
  const kwPrev = one(`SELECT COALESCE(SUM(amount),0) AS s FROM documents WHERE type='kwitansi' AND ${live} AND substr(doc_date,1,7)=?`, prevMonth);

  // 12 bulan terakhir (berakhir di bulan terpilih)
  const [y, mm] = m.split('-').map(Number);
  const months = [];
  for (let i = 11; i >= 0; i--) months.push(new Date(Date.UTC(y, mm - 1 - i, 1)).toISOString().slice(0, 7));
  const series = months.map((key) => {
    const r = one(`SELECT
      COALESCE(SUM(CASE WHEN type='kwitansi' THEN amount END),0) AS revenue,
      COUNT(CASE WHEN type='invoice' THEN 1 END) AS invoices,
      COUNT(CASE WHEN type='kwitansi' THEN 1 END) AS kwitansi
      FROM documents WHERE ${live} AND substr(doc_date,1,7)=?`, key);
    return { month: key, ...r };
  });

  const recent = db.prepare('SELECT * FROM documents ORDER BY id DESC LIMIT 6').all().map(rowToDoc);
  const topPrograms = db.prepare(`SELECT program, COUNT(*) AS n, SUM(amount) AS s FROM documents WHERE type='kwitansi' AND ${live} AND substr(doc_date,1,7)=? AND program != '' GROUP BY program ORDER BY s DESC LIMIT 5`).all(m);

  return {
    month: m,
    invoices_month: invMonth.n, invoiced_month: invMonth.s,
    kwitansi_month: kwMonth.n, revenue_month: kwMonth.s, revenue_prev_month: kwPrev.s,
    invoices_all: invAll.n, kwitansi_all: kwAll.n, revenue_all: kwAll.s,
    outstanding_count: outstanding.n, outstanding_amount: outstanding.s, overdue_count: overdue.n,
    series, recent, top_programs: topPrograms,
  };
}
