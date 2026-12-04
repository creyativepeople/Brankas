import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (fs.existsSync(path.join(ROOT, '.env'))) process.loadEnvFile(path.join(ROOT, '.env'));

const { default: express } = await import('express');
const { config } = await import('./config.js');
const { db, audit } = await import('./db.js');
const auth = await import('./auth.js');
const settingsMod = await import('./settings.js');
const docs = await import('./documents.js');
const { renderPrintPage } = await import('./render.js');
const { buildExport } = await import('./export.js');
const { todayIso, BULAN } = await import('./format.js');
const catalog = await import('./catalog.js');
const regs = await import('./registrations.js');
const outbox = await import('./outbox.js');

auth.ensureAdmin();

// Rahasia server untuk token form publik & hash IP (dibuat sekali, disimpan di DB, tidak pernah dikirim ke browser).
const SERVER_SECRET = (() => {
  const row = db.prepare("SELECT value FROM settings WHERE key = '_server_secret'").get();
  if (row) return row.value;
  const v = crypto.randomBytes(32).toString('hex');
  db.prepare("INSERT INTO settings (key, value) VALUES ('_server_secret', ?)").run(v);
  return v;
})();
const hmac = (s) => crypto.createHmac('sha256', SERVER_SECRET).update(s).digest('base64url');
const publicBase = (req) => config.publicUrl || `${req.protocol}://${req.headers.host}`;

const app = express();
app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', 1);

// ---------- Header keamanan ----------
const TS = 'https://challenges.cloudflare.com';
app.use((req, res, next) => {
  const turnstile = config.turnstileSiteKey && req.path === '/daftar';
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", `script-src 'self'${turnstile ? ' ' + TS : ''}`, "style-src 'self'", "img-src 'self' data: blob:",
    "font-src 'self'", "connect-src 'self'", `frame-src 'self'${turnstile ? ' ' + TS : ''}`, "frame-ancestors 'self'",
    "base-uri 'none'", "form-action 'self'", "object-src 'none'",
  ].join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (config.cookieSecure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

app.use(auth.loadSession);
const jsonSmall = express.json({ limit: '256kb' });
const jsonLarge = express.json({ limit: '2mb' });

const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const noStore = (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); };

// ---------- Halaman publik ----------
const PUB = path.join(ROOT, 'public');
app.get('/login', (req, res) => {
  if (req.user) return res.redirect(302, '/');
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(PUB, 'login.html'));
});
app.get('/healthz', (_req, res) => res.json({ ok: true }));
app.use(express.static(PUB, { index: false, maxAge: '1h', setHeaders: (res, p) => { if (p.endsWith('.html')) res.setHeader('Cache-Control', 'no-store'); } }));

// ---------- Login ----------
const loginLimiter = auth.rateLimiter({ windowMs: 15 * 60e3, max: 8, key: (req) => req.ip });
app.post('/api/login', jsonSmall, noStore, (req, res) => {
  const lim = loginLimiter.check(req);
  if (!lim.ok) {
    res.setHeader('Retry-After', String(lim.retryAfter));
    return res.status(429).json({ error: `Terlalu banyak percobaan. Coba lagi ${Math.ceil(lim.retryAfter / 60)} menit lagi.` });
  }
  const origin = req.headers.origin;
  if (origin && origin !== (config.appOrigin || `${req.protocol}://${req.headers.host}`)) return res.status(403).json({ error: 'Origin tidak diizinkan.' });
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || username.length > 80 || password.length > 200) {
    return res.status(400).json({ error: 'Username atau password tidak valid.' });
  }
  const user = auth.login(username, password);
  if (!user) return res.status(401).json({ error: 'Username atau password salah.' });
  loginLimiter.reset(req);
  const { token } = auth.createSession(user.id);
  auth.setSessionCookie(res, token);
  audit(user.id, 'login', null, req.ip);
  res.json({ ok: true });
});

// ---------- Pendaftaran online (publik, tanpa login) ----------
const regIpLimiter = auth.rateLimiter({ windowMs: 15 * 60e3, max: 6, key: (req) => 'r' + req.ip });
const regDayLimiter = auth.rateLimiter({ windowMs: 24 * 3600e3, max: 30, key: (req) => 'd' + req.ip });
const publicDocLimiter = auth.rateLimiter({ windowMs: 60e3, max: 120, key: (req) => 'p' + req.ip });
const sameOrigin = (req) => !req.headers.origin || req.headers.origin === (config.appOrigin || `${req.protocol}://${req.headers.host}`);

app.get('/daftar', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(PUB, 'daftar.html'));
});

app.get('/api/public/form', noStore, (_req, res) => {
  const s = settingsMod.getSettings();
  const ts = String(Date.now());
  res.json({
    open: Boolean(s.registration_open), company: s.company_name, tagline: s.tagline, website: s.website, intro: s.registration_intro,
    logo: settingsMod.assetVersions().logo ? '/api/public/logo' : '/assets/logo-default.jpg',
    catalog: s.registration_open ? catalog.listCatalog({ activeOnly: true }).map(({ id, program, package: pkg, qty, unit, price, total, description }) => ({ id, program, package: pkg, qty, unit, price, total, description })) : [],
    turnstile: config.turnstileSiteKey || '', form_token: `${ts}.${hmac('form:' + ts)}`,
  });
});
app.get('/api/public/logo', (_req, res) => {
  const a = settingsMod.getAsset('logo'); // hanya logo; tanda tangan & stempel tidak pernah publik
  if (!a) return res.status(404).end();
  res.setHeader('Content-Type', a.mime);
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.end(Buffer.from(a.data));
});

async function verifyTurnstile(token, ip) {
  if (!config.turnstileSecret) return true;
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ secret: config.turnstileSecret, response: token, remoteip: ip }), signal: AbortSignal.timeout(8000),
    });
    const j = await r.json();
    return j.success === true;
  } catch { return false; }
}

app.post('/api/public/register', jsonSmall, noStore, ah(async (req, res) => {
  if (!sameOrigin(req)) return res.status(403).json({ error: 'Origin tidak diizinkan.' });
  for (const lim of [regIpLimiter, regDayLimiter]) {
    const r = lim.check(req);
    if (!r.ok) { res.setHeader('Retry-After', String(r.retryAfter)); return res.status(429).json({ error: 'Terlalu banyak percobaan dari jaringan ini. Coba lagi nanti.' }); }
  }
  const b = req.body || {};
  // Honeypot: kolom tersembunyi yang hanya diisi bot. Pura-pura sukses supaya bot tidak belajar.
  if (b.website) return res.status(202).json({ ok: true });
  // Token form: membuktikan form dibuka dari halaman kita, minimal 3 detik & maksimal 3 jam yang lalu.
  const [ts, sig] = String(b.form_token || '').split('.');
  const age = Date.now() - Number(ts);
  const want = hmac('form:' + ts);
  if (!sig || sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want)) || !(age > 3000 && age < 3 * 3600e3)) {
    return res.status(400).json({ error: 'Form kedaluwarsa. Muat ulang halaman lalu isi lagi ya.' });
  }
  if (!(await verifyTurnstile(b.turnstile, req.ip))) return res.status(400).json({ error: 'Verifikasi anti-robot gagal. Coba lagi.' });
  try {
    const out = regs.createRegistration(b, { ipHash: hmac('ip:' + req.ip).slice(0, 16) });
    res.status(out.duplicate ? 200 : 201).json({ ok: true, ...out, link: publicBase(req) + out.link });
  } catch (e) {
    if (e instanceof regs.RegError || e instanceof docs.DocError) return res.status(e.status).json({ error: e.message, fields: e.fields || null });
    throw e;
  }
}));

// ---------- Dokumen publik lewat link rahasia (dikirim ke peserta via WA/email) ----------
const publicDoc = (req, res) => {
  if (!publicDocLimiter.check(req).ok) { res.status(429).send('Terlalu banyak permintaan.'); return null; }
  const d = outbox.docByToken(req.params.token);
  if (!d || d.voided_at) { res.status(404).type('text').send('Dokumen tidak ditemukan atau sudah tidak berlaku.'); return null; }
  return d;
};
app.get('/d/:token', (req, res) => {
  const d = publicDoc(req, res);
  if (!d) return;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const ctx = { s: settingsMod.getSettings(), assets: settingsMod.assetVersions(), brandBase: `/d/${req.params.token}/brand` };
  res.type('html').send(renderPrintPage(d, ctx, { publicView: true }));
});
app.get('/d/:token/brand/:name', (req, res) => {
  const d = publicDoc(req, res);
  if (!d) return;
  const a = settingsMod.ASSET_NAMES.includes(req.params.name) ? settingsMod.getAsset(req.params.name) : null;
  if (!a) return res.status(404).end();
  res.setHeader('Content-Type', a.mime);
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(Buffer.from(a.data));
});

// ---------- Semua di bawah ini butuh login ----------
app.use(auth.requireAuth);
app.use('/api', noStore, auth.requireCsrf);

app.post('/api/logout', (req, res) => {
  auth.destroySession(req.session.token);
  auth.clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
  res.json({
    user: req.user, csrf: req.session.csrf, settings: settingsMod.getSettings(), assets: settingsMod.assetVersions(),
    ai: Boolean(config.n8nWebhookUrl && config.n8nSecret), today: todayIso(config.timezone),
    notify: Boolean(config.n8nEventsUrl && config.n8nSecret), register_url: `${publicBase(req)}/daftar`,
    reg_counts: regs.registrationCounts(),
  });
});

app.post('/api/password', jsonSmall, (req, res) => {
  const { current, next: nextPw } = req.body || {};
  const row = db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(req.user.id);
  if (!auth.verifyPassword(String(current || ''), row.pass_hash)) return res.status(400).json({ error: 'Password lama salah.' });
  const problem = auth.passwordProblem(nextPw);
  if (problem) return res.status(400).json({ error: problem });
  db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(auth.hashPassword(nextPw), req.user.id);
  auth.destroyUserSessions(req.user.id, req.session.token);
  audit(req.user.id, 'password_change');
  res.json({ ok: true });
});

// ---------- Pengaturan & branding ----------
app.get('/api/settings', (_req, res) => res.json({ settings: settingsMod.getSettings(), assets: settingsMod.assetVersions() }));
app.put('/api/settings', jsonSmall, (req, res) => {
  const r = settingsMod.saveSettings(req.body || {});
  if (r.errors) return res.status(400).json({ error: r.errors.join(' ') });
  audit(req.user.id, 'settings_update');
  res.json(r);
});
app.put('/api/assets/:name', jsonLarge, (req, res) => {
  const r = settingsMod.saveAsset(req.params.name, req.body && req.body.dataUrl);
  if (r.error) return res.status(400).json({ error: r.error });
  audit(req.user.id, 'asset_update', null, req.params.name);
  res.json({ ok: true, assets: settingsMod.assetVersions() });
});
app.delete('/api/assets/:name', (req, res) => {
  if (!settingsMod.ASSET_NAMES.includes(req.params.name)) return res.status(404).json({ error: 'Tidak ditemukan.' });
  settingsMod.deleteAsset(req.params.name);
  audit(req.user.id, 'asset_delete', null, req.params.name);
  res.json({ ok: true, assets: settingsMod.assetVersions() });
});
app.get('/brand/:name', (req, res) => {
  const a = settingsMod.ASSET_NAMES.includes(req.params.name) ? settingsMod.getAsset(req.params.name) : null;
  if (!a) return res.status(404).end();
  res.setHeader('Content-Type', a.mime);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.end(Buffer.from(a.data));
});

// ---------- Dokumen ----------
const sendDocError = (res, e) => {
  if (e instanceof docs.DocError) return res.status(e.status).json({ error: e.message });
  throw e;
};

app.get('/api/stats', (req, res) => res.json(docs.stats(String(req.query.month || ''))));
app.get('/api/documents', (req, res) => res.json(docs.listDocs({
  type: req.query.type, month: req.query.month, q: req.query.q, status: req.query.status,
  limit: req.query.limit, offset: req.query.offset,
})));
app.get('/api/documents/:id', (req, res) => {
  const d = docs.getDoc(Number(req.params.id));
  if (!d) return res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
  if (d.type === 'invoice') d.paid = docs.paidForInvoice(d.id);
  res.json(d);
});
app.post('/api/documents', jsonSmall, (req, res) => {
  const type = req.body && req.body.type;
  if (!['invoice', 'kwitansi'].includes(type)) return res.status(400).json({ error: 'Jenis dokumen tidak valid.' });
  try {
    const d = docs.createDoc(type, req.body.fields, req.user.id);
    d.queued = req.body.send === true && outbox.canSend(d) ? Boolean(outbox.enqueueDocEvent(type === 'invoice' ? 'invoice.created' : 'payment.received', d)) : false;
    res.status(201).json(d);
  } catch (e) { sendDocError(res, e); }
});
app.post('/api/documents/:id/send', (req, res) => {
  const d = docs.getDoc(Number(req.params.id));
  if (!d || d.voided_at) return res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
  if (!outbox.canSend(d)) return res.status(400).json({ error: 'Dokumen ini belum punya nomor WhatsApp atau email penerima.' });
  const id = outbox.enqueueDocEvent('document.send', d);
  audit(req.user.id, 'send', d.id, `outbox ${id}`);
  res.json({ ok: true, outbox_id: id, notify: Boolean(config.n8nEventsUrl) });
});
app.get('/api/documents/:id/link', (req, res) => {
  const d = docs.getDoc(Number(req.params.id));
  if (!d) return res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
  res.json({ link: publicBase(req) + outbox.docLink(d.id).replace(config.publicUrl, ''), notif: outbox.latestOutboxForDoc(d.id), can_send: outbox.canSend(d) });
});
app.post('/api/documents/:id/link/rotate', (req, res) => {
  const d = docs.getDoc(Number(req.params.id));
  if (!d) return res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
  const link = outbox.rotateDocToken(d.id);
  audit(req.user.id, 'link_rotate', d.id);
  res.json({ link: publicBase(req) + link.replace(config.publicUrl, '') });
});
app.post('/api/invoices/:id/pay', jsonSmall, (req, res) => {
  try { res.status(201).json(regs.markPaid(Number(req.params.id), req.body, req.user.id)); } catch (e) { sendDocError(res, e); }
});

// ---------- Katalog, pendaftar, notifikasi ----------
const sendKnown = (res, e) => {
  if (e instanceof catalog.CatalogError || e instanceof regs.RegError) return res.status(e.status).json({ error: e.message });
  throw e;
};
app.get('/api/catalog', (_req, res) => res.json(catalog.listCatalog()));
app.post('/api/catalog', jsonSmall, (req, res) => {
  try { const it = catalog.saveCatalogItem(req.body); audit(req.user.id, 'catalog_add', null, it.program); res.status(201).json(it); } catch (e) { sendKnown(res, e); }
});
app.put('/api/catalog/:id', jsonSmall, (req, res) => {
  try { const it = catalog.saveCatalogItem(req.body, Number(req.params.id)); audit(req.user.id, 'catalog_edit', null, it.program); res.json(it); } catch (e) { sendKnown(res, e); }
});
app.delete('/api/catalog/:id', (req, res) => {
  try { catalog.deleteCatalogItem(req.params.id); audit(req.user.id, 'catalog_delete', null, req.params.id); res.json({ ok: true }); } catch (e) { sendKnown(res, e); }
});
app.get('/api/registrations', (req, res) => res.json(regs.listRegistrations({ q: req.query.q, status: req.query.status, limit: req.query.limit, offset: req.query.offset })));
app.put('/api/registrations/:id/account', jsonSmall, (req, res) => {
  try { const r = regs.setAccountStatus(req.params.id, req.body); audit(req.user.id, 'account_update', null, req.params.id); res.json(r); } catch (e) { sendKnown(res, e); }
});
app.get('/api/outbox', (req, res) => res.json({ items: outbox.listOutbox({ limit: req.query.limit }), summary: outbox.outboxSummary(), connected: Boolean(config.n8nEventsUrl) }));
app.post('/api/outbox/:id/retry', (req, res) => {
  if (!outbox.retryOutbox(req.params.id)) return res.status(400).json({ error: 'Hanya pengiriman yang gagal/terlewat yang bisa dicoba lagi.' });
  audit(req.user.id, 'outbox_retry', null, req.params.id);
  res.json({ ok: true });
});
app.put('/api/documents/:id', jsonSmall, (req, res) => {
  try { res.json(docs.updateDoc(Number(req.params.id), (req.body || {}).fields, req.user.id)); } catch (e) { sendDocError(res, e); }
});
app.post('/api/documents/:id/void', jsonSmall, (req, res) => {
  try { res.json(docs.voidDoc(Number(req.params.id), req.user.id, String((req.body || {}).reason || '').slice(0, 200))); } catch (e) { sendDocError(res, e); }
});
app.get('/api/invoices/open', (_req, res) => res.json(docs.openInvoices()));
app.get('/api/students', (_req, res) => res.json(docs.listStudents()));
app.get('/api/suggest', (req, res) => {
  const type = req.query.type === 'kwitansi' ? 'kwitansi' : 'invoice';
  res.json({ number: docs.suggestNumber(type, String(req.query.date || '')).number, student_id: docs.suggestStudentId() });
});

const renderCtx = () => ({ s: settingsMod.getSettings(), assets: settingsMod.assetVersions() });

app.post('/api/preview', jsonSmall, (req, res) => {
  const { type, fields, id } = req.body || {};
  if (!['invoice', 'kwitansi'].includes(type)) return res.status(400).json({ error: 'Jenis dokumen tidak valid.' });
  try {
    const doc = docs.previewDoc(type, fields, Number(id) || 0);
    res.json({ html: renderPrintPage(doc, renderCtx(), { preview: true }), number: doc.number, amount: doc.amount });
  } catch (e) { sendDocError(res, e); }
});

app.get('/print/:id', (req, res) => {
  const d = docs.getDoc(Number(req.params.id));
  if (!d) return res.status(404).send('Dokumen tidak ditemukan.');
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(renderPrintPage(d, renderCtx()));
});

// ---------- AI (n8n + LLM Router) ----------
const aiLimiter = auth.rateLimiter({ windowMs: 60e3, max: 15, key: (req) => 'u' + req.user.id });
app.post('/api/ai/fill', jsonSmall, ah(async (req, res) => {
  if (!config.n8nWebhookUrl || !config.n8nSecret) return res.status(503).json({ error: 'AI belum disambungkan. Isi N8N_WEBHOOK_URL dan N8N_SECRET di .env.' });
  const lim = aiLimiter.check(req);
  if (!lim.ok) return res.status(429).json({ error: 'Pelan-pelan ya, tunggu sebentar sebelum kirim pesan lagi.' });
  const b = req.body || {};
  const message = String(b.message || '').trim().slice(0, 4000);
  if (!message) return res.status(400).json({ error: 'Pesan kosong.' });
  const mode = b.mode === 'kwitansi' ? 'kwitansi' : 'invoice';
  const s = settingsMod.getSettings();
  const current = docs.cleanFields(mode, b.current || {}, { partial: true });
  const history = (Array.isArray(b.history) ? b.history : []).slice(-8)
    .map((h) => ({ role: h && h.role === 'assistant' ? 'assistant' : 'user', content: String((h && h.content) || '').slice(0, 800) }));

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), config.n8nTimeoutMs);
  let data;
  try {
    const r = await fetch(config.n8nWebhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-creyativepay-secret': config.n8nSecret },
      body: JSON.stringify({ message, mode, today: todayIso(config.timezone), current, history, company: { name: s.company_name, default_pay_method: s.default_pay_method, due_days: s.due_days } }),
      signal: ctrl.signal,
    });
    if (!r.ok) {
      console.warn('[AI] n8n status', r.status);
      return res.status(502).json({ error: 'AI lagi sibuk atau gagal menjawab. Coba lagi sebentar.' });
    }
    data = await r.json();
  } catch (e) {
    console.warn('[AI] gagal:', e.name === 'AbortError' ? 'timeout' : e.message);
    return res.status(504).json({ error: 'AI tidak merespons. Coba lagi, atau isi form manual dulu.' });
  } finally {
    clearTimeout(timer);
  }

  const outMode = data.mode === 'kwitansi' ? 'kwitansi' : data.mode === 'invoice' ? 'invoice' : mode;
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

  audit(req.user.id, 'ai_fill', null, outMode);
  res.json({ reply: String(data.reply || 'Form sudah aku isi, cek dulu ya.').slice(0, 1200) + (notes.length ? '\n\n' + notes.join(' ') : ''), mode: outMode, fields });
}));

// ---------- Export & backup ----------
app.get('/api/export', (req, res) => {
  const period = String(req.query.period || '');
  if (!/^\d{4}(-\d{2})?$/.test(period)) return res.status(400).json({ error: 'Periode tidak valid.' });
  const format = ['xlsx', 'csv-invoice', 'csv-kwitansi'].includes(req.query.format) ? req.query.format : 'xlsx';
  const out = buildExport(period, format);
  const label = period.length === 7 ? `${BULAN[+period.slice(5) - 1]}_${period.slice(0, 4)}` : period;
  audit(req.user.id, 'export', null, `${period} ${format}`);
  res.setHeader('Content-Type', out.mime);
  res.setHeader('Content-Disposition', `attachment; filename="CreyativePay_${out.suffix}_${label}.${out.ext}"`);
  res.send(out.body);
});

app.get('/api/backup', (req, res) => {
  const tmp = path.join(os.tmpdir(), `cpay-backup-${crypto.randomBytes(6).toString('hex')}.sqlite`);
  db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
  audit(req.user.id, 'backup');
  res.download(tmp, `CreyativePay_backup_${todayIso(config.timezone)}.sqlite`, () => fs.rm(tmp, { force: true }, () => {}));
});

// ---------- Aplikasi (SPA) ----------
app.get('/', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(PUB, 'app.html'));
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Tidak ditemukan.' }));
app.use((_req, res) => res.status(404).send('Halaman tidak ditemukan.'));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Data terlalu besar.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Format data tidak valid.' });
  console.error('[CreyativePay] error:', err);
  res.status(500).json({ error: 'Terjadi kesalahan di server. Coba lagi.' });
});

// ---------- Worker antrian notifikasi -> n8n ----------
outbox.startOutboxWorker(async (payload) => {
  const r = await fetch(config.n8nEventsUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-creyativepay-secret': config.n8nSecret },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error(`n8n membalas status ${r.status}`);
  return r.json().catch(() => ({}));
});

app.listen(config.port, config.host, () => {
  console.log(`[CreyativePay] jalan di http://${config.host}:${config.port}`);
});
