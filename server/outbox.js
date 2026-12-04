// Link dokumen publik + antrian event ke n8n (WhatsApp via WAHA, email, buat akun LMS).
// Event disimpan dulu di SQLite lalu dikirim oleh worker dengan retry, jadi tidak hilang saat n8n sedang mati.
import { db, nowIso, randomToken } from './db.js';
import { getDoc, paidForInvoice } from './documents.js';
import { getSettings } from './settings.js';
import { config } from './config.js';
import { rupiah, longDate, terbilang } from './format.js';

// ---------- Link publik dokumen ----------
const TOKEN_RE = /^[A-Za-z0-9_-]{24,64}$/;

export function docToken(docId) {
  const r = db.prepare('SELECT token FROM doc_links WHERE doc_id = ?').get(docId);
  if (r) return r.token;
  const token = randomToken(24);
  db.prepare('INSERT INTO doc_links (doc_id, token, created_at) VALUES (?, ?, ?)').run(docId, token, nowIso());
  return token;
}
export const docLink = (docId) => `${config.publicUrl}/d/${docToken(docId)}`;

export function docByToken(token) {
  if (!TOKEN_RE.test(String(token || ''))) return null;
  const r = db.prepare('SELECT doc_id FROM doc_links WHERE token = ?').get(token);
  return r ? getDoc(r.doc_id) : null;
}

export function rotateDocToken(docId) {
  db.prepare('DELETE FROM doc_links WHERE doc_id = ?').run(docId);
  return docLink(docId);
}

// ---------- Kontak ----------
// Nomor WA dalam format internasional tanpa + (628xxx), sesuai format chatId WAHA.
export function normalizeWa(raw) {
  let d = String(raw || '').replace(/[^\d]/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  return /^62\d{8,13}$/.test(d) ? d : '';
}
export const displayWa = (raw) => { const n = normalizeWa(raw); return n ? '0' + n.slice(2) : String(raw || ''); };

function contactFor(doc) {
  let f = doc.fields;
  let inv = null;
  if (doc.type === 'kwitansi' && doc.invoice_id) { inv = getDoc(doc.invoice_id); if (inv) f = { ...inv.fields, ...f }; }
  let wa = f.whatsapp || '';
  let email = f.email || '';
  if ((!wa || !email) && doc.student_id) {
    const st = db.prepare('SELECT data FROM students WHERE student_id = ?').get(doc.student_id);
    if (st) { const d = JSON.parse(st.data); wa ||= d.whatsapp || ''; email ||= d.email || ''; }
  }
  return { name: (doc.type === 'kwitansi' ? f.received_from : f.bill_to) || doc.student_name, student_name: doc.student_name, whatsapp: normalizeWa(wa), email: String(email || '').trim() };
}
export const canSend = (doc) => { const c = contactFor(doc); return Boolean(c.whatsapp || c.email); };

// ---------- Susun pesan ----------
const bankLine = (s) => (s.bank_name && s.bank_account ? `${s.bank_name} ${s.bank_account}${s.bank_holder ? ` a.n. ${s.bank_holder}` : ''}` : '');
const plain = (t) => t.replace(/\*/g, '');

function invoiceMessages(doc, link, s, fromRegistration) {
  const f = doc.fields;
  const to = f.bill_to || doc.student_name;
  const bank = bankLine(s);
  const lines = [
    `Halo ${to}! 👋`,
    fromRegistration ? `Terima kasih sudah mendaftar di ${s.company_name}.` : `Berikut tagihan dari ${s.company_name}.`,
    '',
    `🧾 Invoice: ${doc.number}`,
    `👤 Siswa: *${doc.student_name}*`,
    f.program ? `📚 Program: ${f.program}${f.package ? ` (${f.package})` : ''}` : '',
    `💰 Total: *${rupiah(doc.amount)}*`,
    f.due_date ? `📅 Jatuh tempo: ${longDate(f.due_date)}` : '',
    '',
    bank ? `Silakan transfer ke:\n🏦 ${bank}` : 'Info rekening ada di invoice.',
    '',
    `Lihat / unduh invoice:\n${link}`,
    '',
    'Setelah transfer, balas pesan ini dengan foto bukti transfer ya. 🙏',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '');
  const text = lines.join('\n');
  return { whatsapp: text, email: { subject: `Invoice ${doc.number} - ${s.company_name}`, text: plain(text) } };
}

function kwitansiMessages(doc, link, s, inv, withAccount) {
  const f = doc.fields;
  const paid = inv ? paidForInvoice(inv.id) : doc.amount;
  const remaining = inv ? Math.max(0, inv.amount - paid) : 0;
  const lines = [
    `Halo ${f.received_from || doc.student_name}! ✅`,
    `Pembayaran untuk *${doc.student_name}* sudah kami terima. Terima kasih!`,
    '',
    `🧾 Kwitansi: ${doc.number}`,
    `💰 Jumlah: *${rupiah(doc.amount)}*`,
    inv ? (remaining > 0 ? `⏳ Sisa tagihan ${inv.number}: ${rupiah(remaining)}` : `🎉 Invoice ${inv.number}: LUNAS`) : '',
    '',
    `Lihat / unduh kwitansi:\n${link}`,
    withAccount ? '\n{{AKUN}}' : '',
    '',
    `Salam hangat,\n${s.company_name}`,
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '');
  const text = lines.join('\n');
  return { whatsapp: text, email: { subject: `Kwitansi ${doc.number} - Pembayaran diterima - ${s.company_name}`, text: plain(text) } };
}

function docInfo(doc, link) {
  const f = doc.fields;
  return {
    id: doc.id, type: doc.type, number: doc.number, date: doc.doc_date, status: doc.status,
    amount: doc.amount, amount_text: rupiah(doc.amount), terbilang: terbilang(doc.amount),
    due_date: f.due_date || '', program: f.program || f.program_package || '', package: f.package || '', period: f.period || '', link,
  };
}

function registrationFor(invoiceId) {
  return invoiceId ? db.prepare('SELECT * FROM registrations WHERE invoice_id = ?').get(invoiceId) : null;
}

// event: 'invoice.created' (invoice baru), 'payment.received' (kwitansi baru), 'document.send' (kirim ulang manual)
export function buildEvent(event, doc) {
  const s = getSettings();
  const link = docLink(doc.id);
  const recipient = contactFor(doc);
  const company = { name: s.company_name, email: s.email, website: s.website, bank: { name: s.bank_name, account: s.bank_account, holder: s.bank_holder } };
  const base = { event, created_at: nowIso(), company, admin_email: s.admin_notify_email || '', recipient, document: docInfo(doc, link) };

  if (doc.type === 'invoice') {
    const reg = registrationFor(doc.id);
    const out = { ...base, messages: invoiceMessages(doc, link, s, Boolean(reg)), registration_id: reg ? reg.id : null };
    if (reg && event === 'invoice.created') {
      const d = JSON.parse(reg.data);
      out.admin_message = {
        subject: `[Pendaftar baru] ${doc.student_name} - ${doc.fields.program || ''} - ${doc.number}`,
        text: [
          'Ada pendaftar baru dari form online. Invoice sudah otomatis dikirim ke peserta.', '',
          `Siswa      : ${doc.student_name}`, `Orang tua  : ${d.parent_name || '-'}`, `Jenjang    : ${d.grade || '-'}`,
          `WhatsApp   : ${displayWa(reg.whatsapp)}`, `Email      : ${reg.email || '-'}`,
          `Program    : ${doc.fields.program}${doc.fields.package ? ` (${doc.fields.package})` : ''}`,
          `Total      : ${rupiah(doc.amount)}`, `Invoice    : ${doc.number}`, `Link       : ${link}`,
          d.note ? `Catatan    : ${d.note}` : '', '',
          'Setelah peserta transfer, buka CreyativePay > Pendaftar lalu klik "Tandai Lunas".',
        ].filter((l) => l !== null).join('\n'),
      };
    }
    return out;
  }

  const inv = doc.invoice_id ? getDoc(doc.invoice_id) : null;
  const reg = inv ? registrationFor(inv.id) : null;
  const fullyPaid = inv ? paidForInvoice(inv.id) >= inv.amount : true;
  const wantAccount = Boolean(reg && fullyPaid && ['NONE', 'FAILED'].includes(reg.account_status) && event === 'payment.received');
  const out = {
    ...base,
    invoice: inv ? { number: inv.number, amount: inv.amount, paid: paidForInvoice(inv.id), remaining: Math.max(0, inv.amount - paidForInvoice(inv.id)), status: inv.status, link: docLink(inv.id) } : null,
    messages: kwitansiMessages(doc, link, s, inv, wantAccount),
    registration_id: reg ? reg.id : null,
    account: { create: wantAccount },
  };
  if (wantAccount) {
    const d = JSON.parse(reg.data);
    out.account.student = {
      registration_id: reg.id, student_id: inv.student_id, name: inv.student_name, email: reg.email, whatsapp: reg.whatsapp,
      parent_name: d.parent_name || '', grade: d.grade || '', program: inv.fields.program || '', package: inv.fields.package || '',
    };
  }
  return out;
}

let kickFn = () => {};
export function enqueueDocEvent(event, doc) {
  const payload = buildEvent(event, doc);
  const r = db.prepare('INSERT INTO outbox (event, doc_id, registration_id, payload, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(event, doc.id, payload.registration_id, '{}', nowIso());
  const id = Number(r.lastInsertRowid);
  payload.event_id = `cpay-${id}`; // dipakai n8n untuk mencegah pesan dobel saat retry
  db.prepare('UPDATE outbox SET payload = ? WHERE id = ?').run(JSON.stringify(payload), id);
  if (payload.account && payload.account.create) {
    db.prepare("UPDATE registrations SET account_status = 'PENDING', account_note = '' WHERE id = ?").run(payload.registration_id);
  }
  queueMicrotask(() => kickFn());
  return id;
}

// ---------- Worker ----------
const BACKOFF_MIN = [1, 5, 15, 60, 180];
const MAX_ATTEMPTS = BACKOFF_MIN.length + 1;
const ACCOUNT_STATUS = ['CREATED', 'FAILED', 'MANUAL', 'PENDING'];
const s120 = (v, n = 120) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

function applyResult(row, body) {
  if (!row.registration_id || !body || typeof body !== 'object' || !body.account || typeof body.account !== 'object') return;
  const a = body.account;
  const status = ACCOUNT_STATUS.includes(String(a.status).toUpperCase()) ? String(a.status).toUpperCase() : null;
  if (!status) return;
  // Password TIDAK pernah disimpan di CreyativePay; n8n mengirimnya langsung ke peserta.
  db.prepare('UPDATE registrations SET account_status = ?, account_username = ?, account_note = ? WHERE id = ?')
    .run(status, s120(a.username), s120(a.note, 300), row.registration_id);
}

// Simpan hanya ringkasan status. Apa pun yang lain dari n8n (mis. password akun) dibuang.
const CH = ['sent', 'failed', 'skipped'];
function safeResult(body) {
  const b = body && typeof body === 'object' ? body : {};
  const ch = (v) => (CH.includes(String(v).toLowerCase()) ? String(v).toLowerCase() : '');
  const out = { whatsapp: ch(b.whatsapp), email: ch(b.email) };
  if (b.account && typeof b.account === 'object') out.account = { status: s120(b.account.status, 20), username: s120(b.account.username) };
  return out;
}

let running = false;
export async function processOutbox(send) {
  if (running) return;
  running = true;
  try {
    const rows = db.prepare("SELECT * FROM outbox WHERE status = 'PENDING' AND next_at <= ? ORDER BY id LIMIT 10").all(Date.now());
    for (const row of rows) {
      if (!config.n8nEventsUrl) {
        db.prepare("UPDATE outbox SET status = 'SKIPPED', last_error = ? WHERE id = ?").run('n8n belum disambung (N8N_EVENTS_URL kosong).', row.id);
        if (row.registration_id) db.prepare("UPDATE registrations SET account_status = 'NONE' WHERE id = ? AND account_status = 'PENDING'").run(row.registration_id);
        continue;
      }
      const attempts = row.attempts + 1;
      try {
        const body = await send(JSON.parse(row.payload));
        if (body && body.ok === false) throw new Error(s120(body.error || 'n8n menolak event', 300));
        db.prepare("UPDATE outbox SET status = 'SENT', attempts = ?, sent_at = ?, last_error = '', result = ? WHERE id = ?")
          .run(attempts, nowIso(), JSON.stringify(safeResult(body)), row.id);
        applyResult(row, body);
      } catch (e) {
        const failed = attempts >= MAX_ATTEMPTS;
        db.prepare('UPDATE outbox SET status = ?, attempts = ?, next_at = ?, last_error = ? WHERE id = ?')
          .run(failed ? 'FAILED' : 'PENDING', attempts, Date.now() + (BACKOFF_MIN[attempts - 1] || 0) * 60e3, s120(e.message, 300), row.id);
        if (failed && row.registration_id) db.prepare("UPDATE registrations SET account_status = 'FAILED', account_note = ? WHERE id = ? AND account_status = 'PENDING'").run('Pengiriman ke n8n gagal.', row.registration_id);
      }
    }
  } finally {
    running = false;
  }
}

export function startOutboxWorker(send, intervalMs = 15000) {
  kickFn = () => { processOutbox(send).catch((e) => console.error('[outbox]', e)); };
  const t = setInterval(kickFn, intervalMs);
  if (t && t.unref) t.unref();
  kickFn();
}

export function retryOutbox(id) {
  const r = db.prepare("UPDATE outbox SET status = 'PENDING', attempts = 0, next_at = 0, last_error = '' WHERE id = ? AND status IN ('FAILED','SKIPPED')").run(Number(id) || 0);
  if (r.changes) queueMicrotask(() => kickFn());
  return r.changes > 0;
}

function outRow(r) {
  let result = {};
  try { result = r.result ? JSON.parse(r.result) : {}; } catch { /* */ }
  return { id: r.id, event: r.event, doc_id: r.doc_id, registration_id: r.registration_id, status: r.status, attempts: r.attempts, last_error: r.last_error, created_at: r.created_at, sent_at: r.sent_at, whatsapp: result.whatsapp || '', email: result.email || '' };
}
export function latestOutboxForDoc(docId) {
  const r = db.prepare('SELECT * FROM outbox WHERE doc_id = ? ORDER BY id DESC LIMIT 1').get(docId);
  return r ? outRow(r) : null;
}
export function listOutbox({ limit = 50 } = {}) {
  return db.prepare('SELECT o.*, d.number FROM outbox o LEFT JOIN documents d ON d.id = o.doc_id ORDER BY o.id DESC LIMIT ?').all(Math.min(Number(limit) || 50, 200))
    .map((r) => ({ ...outRow(r), number: r.number || '' }));
}
export function outboxSummary() {
  return db.prepare("SELECT COUNT(CASE WHEN status='PENDING' THEN 1 END) AS pending, COUNT(CASE WHEN status='FAILED' THEN 1 END) AS failed, COUNT(CASE WHEN status='SKIPPED' THEN 1 END) AS skipped FROM outbox").get();
}
