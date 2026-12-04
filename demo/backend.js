// "Server" CreyativePay versi demo: memakai modul server asli (documents, settings, render, format)
// di atas SQLite browser. Rute & validasinya sama dengan server/index.js.
import { db, audit } from '../server/db.js';
import * as settingsMod from '../server/settings.js';
import * as docs from '../server/documents.js';
import { renderPrintPage } from '../server/render.js';
import { todayIso } from '../server/format.js';
import * as catalog from '../server/catalog.js';
import * as regs from '../server/registrations.js';
import * as outbox from '../server/outbox.js';
import { config } from '../server/config.js';
import { simulateAi } from './ai-sim.js';
import PRINT_CSS from '../public/print.css';

const TZ = 'Asia/Jakarta';
const USER = { id: 1, username: 'demo', name: 'Admin Demo' };

export const DEMO_LOGO = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 110"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#45b4e5"/><stop offset="1" stop-color="#6aab3d"/></linearGradient></defs><rect x="4" y="9" width="92" height="92" rx="24" fill="url(#g)"/><text x="50" y="69" font-family="Arial,sans-serif" font-size="36" font-weight="800" fill="#fff" text-anchor="middle">LD</text><text x="112" y="58" font-family="Arial,sans-serif" font-size="34" font-weight="800" fill="#1e4e79">Lembaga</text><text x="112" y="92" font-family="Arial,sans-serif" font-size="26" font-weight="700" fill="#6aab3d">DEMO</text></svg>');

const WATERMARK_CSS = `.sheet::before{content:"CONTOH \\00B7  DEMO";position:absolute;top:40%;left:50%;transform:translate(-50%,-50%) rotate(-24deg);font:800 54pt Arial,sans-serif;letter-spacing:.06em;color:rgba(30,78,121,.08);white-space:nowrap;pointer-events:none;z-index:5}`;

const DEMO_SETTINGS = {
  company_name: 'Lembaga Demo', brand_title: 'LEMBAGA DEMO', tagline: 'Belajar Jadi Menyenangkan',
  website: 'www.contoh.id', email: 'admin@contoh.id', service_line: 'Online, Offline, dan Home Visit',
  bank_name: 'Bank Contoh', bank_account: '000 000 0000', bank_holder: 'Lembaga Demo',
  signer_name: 'Nama Penandatangan', signer_title: 'Direktur', admin_finance: 'Admin Keuangan',
  kw_created_by: 'Admin Lembaga Demo', invoice_format: 'INV/DEMO/{YYYY}/{SEQ}',
  kwitansi_format: 'KW/DEMO/{SEQ}/{MM}/{YYYY}', student_id_format: 'DEMO-SIS-{SEQ}',
  invoice_notes: 'Invoice ini adalah tagihan resmi layanan dan wajib dibayar sesuai tanggal jatuh tempo.\nKirim bukti pembayaran lewat WhatsApp/email resmi untuk divalidasi.',
  registration_open: true, admin_notify_email: 'admin@contoh.id', auto_send: true,
  kwitansi_note: 'Receipt ini adalah bukti pembayaran yang sah setelah pembayaran terverifikasi. Simpan receipt ini untuk keperluan administrasi.',
};

// ---------- Data contoh (nama fiktif) ----------
const STUDENTS = [
  ['Alya Putri Ramadhani', 'Ibu Rina Ramadhani', 'SMP Kelas 8', 'Les Privat Matematika', 205000, 16],
  ['Raka Pratama', 'Bapak Hendra Pratama', 'SD Kelas 5', 'Calistung & Matematika Dasar', 150000, 8],
  ['Nadia Salsabila', 'Ibu Dewi Lestari', 'SMA Kelas 11', 'Les Privat Fisika', 225000, 12],
  ['Dimas Ardiansyah', 'Bapak Agus Ardiansyah', 'SMA Kelas 12', 'Persiapan UTBK Saintek', 250000, 16],
  ['Keisha Amanda', 'Ibu Maya Amanda', 'SD Kelas 3', 'English for Kids', 175000, 8],
  ['Fajar Nugroho', 'Bapak Budi Nugroho', 'SMP Kelas 9', 'Les Privat IPA', 190000, 12],
  ['Salsa Maharani', 'Ibu Sari Maharani', 'SMA Kelas 10', 'Coding untuk Pemula', 240000, 8],
  ['Bima Saputra', 'Bapak Yoga Saputra', 'SD Kelas 6', 'Persiapan Ujian SMP', 180000, 12],
];

const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monthStart = (iso, back) => { const d = new Date(iso.slice(0, 7) + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - back); return d.toISOString().slice(0, 10); };

function seed() {
  db.prepare("INSERT OR IGNORE INTO users (id, username, display_name, pass_hash, created_at) VALUES (1, 'demo', 'Admin Demo', 'demo', ?)").run(new Date().toISOString());
  settingsMod.saveSettings(DEMO_SETTINGS);
  const today = todayIso(TZ);
  let k = 0;
  for (let back = 5; back >= 0; back--) {
    const base = monthStart(today, back);
    const count = 3 + ((5 - back) % 3);
    for (let i = 0; i < count; i++, k++) {
      const [name, parent, grade, program, price, qty] = STUDENTS[k % STUDENTS.length];
      let date = addDays(base, 2 + i * 7);
      if (date > today) date = addDays(today, -i);
      const disc = k % 3 === 0 ? Math.round(qty * price * 0.1) : 0;
      const inv = docs.createDoc('invoice', {
        inv_date: date, due_date: addDays(date, 7), bill_to: parent, student_name: name, grade, program,
        curriculum: 'Kurikulum Merdeka', package: `${qty} sesi`, period: `${qty} pertemuan`,
        items: [{ desc: `Pembayaran Paket ${program}`, qty, unit: 'sesi', price, discount: disc }],
        whatsapp: '0812-0000-' + String(1000 + k).slice(-4), email: '',
      }, USER.id);
      const recent = back === 0 && i >= count - 2;
      if (recent && i === count - 1) continue; // belum dibayar
      const kwDate = addDays(date, 2 + (k % 4)) > today ? today : addDays(date, 2 + (k % 4));
      if (recent || k % 5 === 4) { // bayar sebagian dulu
        docs.createDoc('kwitansi', { invoice_id: inv.id, kw_date: kwDate, amount: Math.round(inv.amount / 2 / 1000) * 1000, pay_method: 'Transfer Bank', payment_note: 'Pembayaran tahap 1' }, USER.id);
        if (recent) continue;
      }
      docs.createDoc('kwitansi', { invoice_id: inv.id, kw_date: kwDate, pay_method: k % 4 === 1 ? 'Tunai' : 'Transfer Bank' }, USER.id);
    }
  }
}

const CATALOG = [
  { program: 'Les Privat Matematika', package: '8 sesi', qty: 8, unit: 'sesi', price: 200000, description: 'SD–SMA, offline/online, 90 menit per sesi.', sort: 1 },
  { program: 'Les Privat Matematika', package: '16 sesi', qty: 16, unit: 'sesi', price: 185000, description: 'Lebih hemat untuk persiapan ujian.', sort: 2 },
  { program: 'English for Kids', package: '12 sesi', qty: 12, unit: 'sesi', price: 175000, description: 'Usia 6–12 tahun, belajar sambil bermain.', sort: 3 },
  { program: 'Persiapan UTBK', package: '20 sesi', qty: 20, unit: 'sesi', price: 250000, description: 'TPS + Literasi, termasuk tryout.', sort: 4 },
];
const REGS = [
  ['Gilang Mahendra', 'Ibu Wulan Mahendra', 'SMP Kelas 8', '081234500011', 'wulan@contoh.id', 1, 'paid'],
  ['Aulia Rahma', '', 'SMA Kelas 12', '081234500012', 'aulia@contoh.id', 3, 'unpaid'],
  ['Kenzo Wijaya', 'Bapak Andre Wijaya', 'SD Kelas 4', '081234500013', 'andre@contoh.id', 2, 'unpaid'],
];

// Pura-pura n8n: balas sukses (WA + email terkirim, akun LMS dibuat) seperti workflow asli.
const slug = (n) => String(n || 'siswa').toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').trim().split(/\s+/).slice(0, 2).join('.');
async function fakeN8n(payload, wait = true) {
  if (wait) await new Promise((r) => setTimeout(r, 1200));
  const r = payload.recipient || {};
  const out = { ok: true, whatsapp: r.whatsapp ? 'sent' : 'skipped', email: r.email ? 'sent' : 'skipped' };
  if (wait) sentLog.push({ name: r.name || r.student_name || 'peserta', event: payload.event, account: Boolean(payload.account && payload.account.create) });
  if (payload.account && payload.account.create) out.account = { status: 'CREATED', username: slug(payload.account.student && payload.account.student.name) + '.' + (payload.registration_id || 0) };
  return out;
}

function seedRegistrations() {
  for (const c of CATALOG) catalog.saveCatalogItem({ ...c, active: true });
  const items = catalog.listCatalog();
  for (const [student_name, parent_name, grade, whatsapp, email, ci, state] of REGS) {
    const out = regs.createRegistration({ student_name, parent_name, grade, whatsapp, email, catalog_id: items[ci - 1].id, consent: true, note: '' }, { ipHash: 'demo' });
    if (state === 'paid') {
      const inv = docs.getInvoiceByNumber(out.number);
      regs.markPaid(inv.id, { pay_method: 'Transfer Bank', send: true }, USER.id);
    }
  }
}

if (!db.restored) { seed(); seedRegistrations(); }
db.persist();

const sentLog = [];
let pumping = false;
async function pump(wait = true) {
  if (pumping) return;
  pumping = true;
  try {
    await outbox.processOutbox((p) => fakeN8n(p, wait));
    db.persist();
    if (sentLog.length) globalThis.dispatchEvent(new CustomEvent('demo-sent', { detail: sentLog.splice(0) }));
  } finally { pumping = false; }
}
export async function initDemo() {
  await pump(false);
  setInterval(() => { pump(true).catch((e) => console.error(e)); }, 2500);
}

export function publicDocHtml(token) {
  const d = outbox.docByToken(token);
  if (!d || d.voided_at) return null;
  return { doc: d, html: fixUrls(renderPrintPage(d, { ...renderCtx(), brandBase: '/brand' }, { publicView: true })) };
}

export function resetDemo() { try { localStorage.removeItem('cpay-demo-db-v2'); } catch { /* */ } }

// ---------- Gambar & stylesheet di dalam HTML hasil render ----------
function assetUrl(name) {
  const a = settingsMod.getAsset(name);
  return a ? String(a.data) : (name === 'logo' ? DEMO_LOGO : '');
}
export function fixUrls(htmlStr) {
  return String(htmlStr)
    .replace(/\/brand\/(logo|signature|stamp)\?v=[^"'\s)]*/g, (_m, n) => assetUrl(n))
    .replace(/\/brand\/(logo|signature|stamp)(?=["'])/g, (_m, n) => assetUrl(n))
    .replace(/\/assets\/logo-default\.jpg/g, DEMO_LOGO)
    .replace('<link rel="stylesheet" href="/print.css">', `<style>${PRINT_CSS}\n${WATERMARK_CSS}</style>`)
    .replace(/<script src="\/print\.js"><\/script>/, '');
}
export function printHtml(id) {
  const d = docs.getDoc(Number(id));
  if (!d) return null;
  return { doc: d, html: fixUrls(renderPrintPage(d, renderCtx(), { preview: true })) };
}

const renderCtx = () => ({ s: settingsMod.getSettings(), assets: settingsMod.assetVersions() });

// ---------- Router (meniru Express di server/index.js) ----------
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const need = (cond, status, msg) => { if (!cond) throw new HttpError(status, msg); };
const docTry = (fn) => { try { return fn(); } catch (e) { if (e instanceof docs.DocError) throw new HttpError(e.status, e.message); throw e; } };

function sniffDataUrl(dataUrl) {
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return { error: 'Format gambar harus PNG, JPG, atau WEBP.' };
  const head = atob(m[2].slice(0, 24));
  const len = Math.floor(m[2].length * 3 / 4);
  if (len > 1024 * 1024) return { error: 'Ukuran gambar maksimal 1 MB.' };
  const b = (i) => head.charCodeAt(i);
  const mime = b(0) === 0x89 && head.slice(1, 4) === 'PNG' ? 'image/png'
    : b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff ? 'image/jpeg'
      : head.slice(0, 4) === 'RIFF' && head.slice(8, 12) === 'WEBP' ? 'image/webp' : null;
  if (!mime) return { error: 'File bukan gambar yang valid.' };
  return { mime };
}

async function route(method, path, q, body) {
  const seg = path.split('/').filter(Boolean); // ['api', ...]
  const p = '/' + seg.join('/');
  const id = Number(seg[2]);

  if (p === '/api/me' && method === 'GET') {
    return { user: USER, csrf: 'demo', settings: settingsMod.getSettings(), assets: settingsMod.assetVersions(), ai: true, today: todayIso(TZ),
      notify: true, register_url: config.publicUrl + '/daftar', reg_counts: regs.registrationCounts() };
  }
  // ----- Publik (form pendaftaran) -----
  if (p === '/api/public/form') {
    const s = settingsMod.getSettings();
    return {
      open: Boolean(s.registration_open), company: s.company_name, tagline: s.tagline, website: s.website, intro: s.registration_intro,
      logo: assetUrl('logo'),
      catalog: s.registration_open ? catalog.listCatalog({ activeOnly: true }).map(({ id, program, package: pkg, qty, unit, price, total, description }) => ({ id, program, package: pkg, qty, unit, price, total, description })) : [],
      turnstile: '', form_token: 'demo',
    };
  }
  if (p === '/api/public/register' && method === 'POST') {
    const b = body || {};
    if (b.website) return { ok: true };
    await new Promise((r) => setTimeout(r, 700));
    try {
      const out = regs.createRegistration(b, { ipHash: 'demo' });
      return { ok: true, ...out, link: config.publicUrl + out.link };
    } catch (e) {
      if (e instanceof regs.RegError || e instanceof docs.DocError) throw Object.assign(new HttpError(e.status, e.message), { fields: e.fields || null });
      throw e;
    }
  }
  // ----- Kirim, link publik, lunas -----
  if (seg[1] === 'documents' && seg[3] === 'send' && method === 'POST') {
    const d = docs.getDoc(id);
    need(d && !d.voided_at, 404, 'Dokumen tidak ditemukan.');
    need(outbox.canSend(d), 400, 'Dokumen ini belum punya nomor WhatsApp atau email penerima.');
    return { ok: true, outbox_id: outbox.enqueueDocEvent('document.send', d), notify: true };
  }
  if (seg[1] === 'documents' && seg[3] === 'link' && seg[4] === 'rotate') {
    need(docs.getDoc(id), 404, 'Dokumen tidak ditemukan.');
    return { link: outbox.rotateDocToken(id) };
  }
  if (seg[1] === 'documents' && seg[3] === 'link') {
    const d = docs.getDoc(id);
    need(d, 404, 'Dokumen tidak ditemukan.');
    return { link: outbox.docLink(d.id), notif: outbox.latestOutboxForDoc(d.id), can_send: outbox.canSend(d) };
  }
  if (seg[1] === 'invoices' && seg[3] === 'pay' && method === 'POST') return docTry(() => regs.markPaid(id, body || {}, USER.id));
  // ----- Katalog, pendaftar, notifikasi -----
  const known = (fn) => { try { return fn(); } catch (e) { if (e instanceof catalog.CatalogError || e instanceof regs.RegError) throw new HttpError(e.status, e.message); throw e; } };
  if (p === '/api/catalog' && method === 'GET') return catalog.listCatalog();
  if (p === '/api/catalog' && method === 'POST') return known(() => catalog.saveCatalogItem(body || {}));
  if (seg[1] === 'catalog' && method === 'PUT') return known(() => catalog.saveCatalogItem(body || {}, id));
  if (seg[1] === 'catalog' && method === 'DELETE') return known(() => { catalog.deleteCatalogItem(seg[2]); return { ok: true }; });
  if (p === '/api/registrations') return regs.listRegistrations({ q: q.get('q') || undefined, status: q.get('status') || undefined, limit: q.get('limit') || undefined, offset: q.get('offset') || undefined });
  if (seg[1] === 'registrations' && seg[3] === 'account') return known(() => regs.setAccountStatus(seg[2], body || {}));
  if (p === '/api/outbox') return { items: outbox.listOutbox({ limit: q.get('limit') || undefined }), summary: outbox.outboxSummary(), connected: true };
  if (seg[1] === 'outbox' && seg[3] === 'retry') {
    need(outbox.retryOutbox(seg[2]), 400, 'Hanya pengiriman yang gagal/terlewat yang bisa dicoba lagi.');
    return { ok: true };
  }
  if (p === '/api/logout') return { ok: true };
  if (p === '/api/password') throw new HttpError(400, 'Di mode demo password tidak bisa diganti. Di versi live, fitur ini aktif.');
  if (p === '/api/settings' && method === 'GET') return { settings: settingsMod.getSettings(), assets: settingsMod.assetVersions() };
  if (p === '/api/settings' && method === 'PUT') {
    const r = settingsMod.saveSettings(body || {});
    need(!r.errors, 400, r.errors && r.errors.join(' '));
    audit(USER.id, 'settings_update');
    return r;
  }
  if (seg[1] === 'assets' && seg.length === 3) {
    need(settingsMod.ASSET_NAMES.includes(seg[2]), 404, 'Tidak ditemukan.');
    if (method === 'DELETE') { settingsMod.deleteAsset(seg[2]); return { ok: true, assets: settingsMod.assetVersions() }; }
    const chk = sniffDataUrl(body && body.dataUrl);
    need(!chk.error, 400, chk.error);
    db.prepare(`INSERT INTO assets (name, mime, data, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at`)
      .run(seg[2], chk.mime, String(body.dataUrl), new Date().toISOString());
    return { ok: true, assets: settingsMod.assetVersions() };
  }
  if (p === '/api/stats') return docs.stats(String(q.get('month') || ''));
  if (p === '/api/documents' && method === 'GET') {
    return docs.listDocs({ type: q.get('type') || undefined, month: q.get('month') || undefined, q: q.get('q') || undefined, status: q.get('status') || undefined, limit: q.get('limit') || undefined, offset: q.get('offset') || undefined });
  }
  if (p === '/api/documents' && method === 'POST') {
    const type = body && body.type;
    need(['invoice', 'kwitansi'].includes(type), 400, 'Jenis dokumen tidak valid.');
    const d = docTry(() => docs.createDoc(type, body.fields, USER.id));
    d.queued = body.send === true && outbox.canSend(d) ? Boolean(outbox.enqueueDocEvent(type === 'invoice' ? 'invoice.created' : 'payment.received', d)) : false;
    return d;
  }
  if (seg[1] === 'documents' && seg.length === 3 && method === 'GET') {
    const d = docs.getDoc(id);
    need(d, 404, 'Dokumen tidak ditemukan.');
    if (d.type === 'invoice') d.paid = docs.paidForInvoice(d.id);
    return d;
  }
  if (seg[1] === 'documents' && seg.length === 3 && method === 'PUT') return docTry(() => docs.updateDoc(id, (body || {}).fields, USER.id));
  if (seg[1] === 'documents' && seg[3] === 'void') return docTry(() => docs.voidDoc(id, USER.id, String((body || {}).reason || '').slice(0, 200)));
  if (p === '/api/invoices/open') return docs.openInvoices();
  if (p === '/api/students') return docs.listStudents();
  if (p === '/api/suggest') {
    const type = q.get('type') === 'kwitansi' ? 'kwitansi' : 'invoice';
    return { number: docs.suggestNumber(type, String(q.get('date') || '')).number, student_id: docs.suggestStudentId() };
  }
  if (p === '/api/preview') {
    const { type, fields, id: eid } = body || {};
    need(['invoice', 'kwitansi'].includes(type), 400, 'Jenis dokumen tidak valid.');
    const doc = docTry(() => docs.previewDoc(type, fields, Number(eid) || 0));
    return { html: fixUrls(renderPrintPage(doc, renderCtx(), { preview: true })), number: doc.number, amount: doc.amount };
  }
  if (p === '/api/ai/fill') {
    const b = body || {};
    const message = String(b.message || '').trim().slice(0, 4000);
    need(message, 400, 'Pesan kosong.');
    const mode = b.mode === 'kwitansi' ? 'kwitansi' : 'invoice';
    await new Promise((r) => setTimeout(r, 900 + Math.random() * 700)); // rasa "berpikir"
    const data = simulateAi(message, mode, todayIso(TZ), docs);
    // Pasca-proses identik dengan server asli:
    const outMode = data.mode;
    const fields = docs.cleanFields(outMode, data.fields || {}, { partial: true });
    const notes = [];
    if (outMode === 'kwitansi' && fields.invoice_ref) {
      const inv = docs.getInvoiceByNumber(fields.invoice_ref);
      if (inv && !inv.voided_at) {
        const fi = inv.fields;
        fields.invoice_id = inv.id;
        fields.invoice_ref = inv.number;
        fields.student_name ||= fi.student_name;
        fields.student_id ||= fi.student_id;
        fields.received_from ||= fi.bill_to || fi.student_name;
        fields.period ||= fi.period;
        fields.program_package ||= [fi.program, fi.package ? 'Paket ' + fi.package : ''].filter(Boolean).join(' - ');
        fields.amount ||= Math.max(0, inv.amount - docs.paidForInvoice(inv.id));
        notes.push(`Data diambil dari invoice ${inv.number}.`);
      } else {
        notes.push(`Invoice ${fields.invoice_ref} tidak ketemu di database, cek lagi nomornya ya.`);
        delete fields.invoice_ref;
      }
    }
    if (fields.student_name) {
      const st = docs.findStudentByName(fields.student_name);
      if (st) {
        fields.student_id ||= st.student_id;
        if (outMode === 'invoice') {
          for (const k of ['bill_to', 'grade', 'whatsapp', 'email', 'address', 'npwp', 'curriculum']) if (!fields[k] && st[k]) fields[k] = st[k];
          if (!fields.program && st.program) fields.program = st.program;
        } else if (!fields.received_from && st.bill_to) fields.received_from = st.bill_to;
        notes.push('Data kontak siswa diambil dari arsip sebelumnya.');
      }
    }
    return { reply: data.reply + (notes.length ? '\n\n' + notes.join(' ') : ''), mode: outMode, fields };
  }
  throw new HttpError(404, 'Tidak ditemukan.');
}

export async function demoFetch(url, opt = {}) {
  const u = new URL(url, 'https://demo.local');
  const method = (opt.method || 'GET').toUpperCase();
  let body;
  try { body = opt.body ? JSON.parse(opt.body) : undefined; } catch { body = undefined; }
  let status = 200, data;
  try {
    data = await route(method, u.pathname, u.searchParams, body);
    if (method === 'POST' && (u.pathname === '/api/documents' || u.pathname === '/api/public/register' || /\/pay$/.test(u.pathname))) status = 201;
  } catch (e) {
    if (e instanceof HttpError) { status = e.status; data = { error: e.message, fields: e.fields || null }; } else { console.error(e); status = 500; data = { error: 'Terjadi kesalahan. Coba lagi.' }; }
  }
  if (method !== 'GET') db.persist();
  return { status, ok: status >= 200 && status < 300, json: async () => JSON.parse(JSON.stringify(data)) };
}
