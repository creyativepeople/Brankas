import crypto from 'node:crypto';
import { db, nowIso } from './db.js';
import { config } from './config.js';

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
export const COOKIE = config.cookieSecure ? '__Host-cpay' : 'cpay';

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pw), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export function verifyPassword(pw, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, 'base64');
  const got = crypto.scryptSync(String(pw), Buffer.from(saltB64, 'base64'), expected.length, { N: +N, r: +r, p: +p });
  return crypto.timingSafeEqual(expected, got);
}

// Hash dummy untuk menyamakan waktu respons saat username tidak ada (anti user-enumeration).
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));

export function passwordProblem(pw) {
  const s = String(pw || '');
  if (s.length < 10) return 'Password minimal 10 karakter.';
  if (s.length > 200) return 'Password terlalu panjang.';
  if (!/[a-zA-Z]/.test(s) || !/[0-9]/.test(s)) return 'Password harus campuran huruf dan angka.';
  return null;
}

export function ensureAdmin() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (count > 0) return;
  if (!config.adminUsername || !config.adminPassword) {
    console.warn('[CreyativePay] Belum ada user. Isi ADMIN_USERNAME dan ADMIN_PASSWORD di .env lalu restart.');
    return;
  }
  const problem = passwordProblem(config.adminPassword);
  if (problem) {
    console.warn('[CreyativePay] ADMIN_PASSWORD ditolak: ' + problem);
    return;
  }
  db.prepare('INSERT INTO users (username, display_name, pass_hash, created_at) VALUES (?, ?, ?, ?)')
    .run(config.adminUsername, config.adminName, hashPassword(config.adminPassword), nowIso());
  console.log(`[CreyativePay] User admin "${config.adminUsername}" dibuat. Hapus ADMIN_PASSWORD dari .env setelah login pertama.`);
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function login(username, password) {
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username || '').trim());
  const ok = verifyPassword(password, user ? user.pass_hash : DUMMY_HASH);
  return ok && user ? user : null;
}

export function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const csrf = crypto.randomBytes(24).toString('base64url');
  const now = Date.now();
  db.prepare('INSERT INTO sessions (token_hash, user_id, csrf, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(token), userId, csrf, now + config.sessionHours * 3600e3, now);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  return { token, csrf };
}

export function destroySession(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

export function destroyUserSessions(userId, exceptToken) {
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, exceptToken ? sha256(exceptToken) : '');
}

export function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

export function setSessionCookie(res, token) {
  const attrs = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${config.sessionHours * 3600}`];
  if (config.cookieSecure) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(res) {
  const attrs = [`${COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0'];
  if (config.cookieSecure) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

// Middleware: isi req.user & req.session jika sesi valid. Sesi diperpanjang (sliding) saat dipakai.
export function loadSession(req, _res, next) {
  const token = readCookie(req, COOKIE);
  if (token) {
    const row = db.prepare(`SELECT s.token_hash, s.csrf, s.expires_at, u.id, u.username, u.display_name
      FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(sha256(token));
    if (row && row.expires_at > Date.now()) {
      req.user = { id: row.id, username: row.username, name: row.display_name };
      req.session = { token, csrf: row.csrf };
      if (row.expires_at - Date.now() < (config.sessionHours * 3600e3) / 2) {
        db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(Date.now() + config.sessionHours * 3600e3, row.token_hash);
      }
    }
  }
  next();
}

export function requireAuth(req, res, next) {
  if (req.user) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Sesi habis, silakan login lagi.' });
  return res.redirect(302, '/login');
}

// Anti-CSRF: request yang mengubah data wajib membawa token CSRF milik sesi + Origin yang cocok.
export function requireCsrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin) {
    const expected = config.appOrigin || `${req.protocol}://${req.headers.host}`;
    if (origin !== expected) return res.status(403).json({ error: 'Origin tidak diizinkan.' });
  }
  const sent = String(req.headers['x-csrf-token'] || '');
  const want = req.session ? req.session.csrf : '';
  if (!want || sent.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(want))) {
    return res.status(403).json({ error: 'Token keamanan tidak valid. Muat ulang halaman.' });
  }
  next();
}

// Rate limiter sederhana di memori (cukup untuk 1 instance).
export function rateLimiter({ windowMs, max, key }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, windowMs).unref();
  return {
    check(req) {
      const k = key(req);
      const now = Date.now();
      let e = hits.get(k);
      if (!e || e.reset < now) { e = { n: 0, reset: now + windowMs }; hits.set(k, e); }
      e.n += 1;
      return { ok: e.n <= max, retryAfter: Math.ceil((e.reset - now) / 1000) };
    },
    reset(req) { hits.delete(key(req)); },
  };
}
