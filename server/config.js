// Semua konfigurasi dibaca dari environment (.env di-load oleh server/index.js).
import path from 'node:path';

const bool = (v, d) => (v == null || v === '' ? d : /^(1|true|yes|on)$/i.test(String(v)));

export const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  dataDir: path.resolve(process.env.DATA_DIR || './data'),
  // Origin publik aplikasi, mis. https://pay.rimu.my.id - dipakai untuk cek Origin (anti-CSRF).
  appOrigin: (process.env.APP_ORIGIN || '').replace(/\/+$/, ''),
  cookieSecure: bool(process.env.COOKIE_SECURE, process.env.NODE_ENV === 'production'),
  trustProxy: bool(process.env.TRUST_PROXY, false),
  sessionHours: Number(process.env.SESSION_HOURS || 12),
  adminUsername: process.env.ADMIN_USERNAME || '',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  adminName: process.env.ADMIN_NAME || 'Admin',
  n8nWebhookUrl: process.env.N8N_WEBHOOK_URL || '',
  n8nSecret: process.env.N8N_SECRET || '',
  n8nTimeoutMs: Number(process.env.N8N_TIMEOUT_MS || 90000),
  // Webhook n8n untuk event (kirim WA via WAHA, email, buat akun LMS). Secret sama dengan N8N_SECRET.
  n8nEventsUrl: process.env.N8N_EVENTS_URL || '',
  // Alamat publik untuk link dokumen di WA/email. Default = APP_ORIGIN.
  publicUrl: (process.env.PUBLIC_URL || process.env.APP_ORIGIN || '').replace(/\/+$/, ''),
  // Opsional: Cloudflare Turnstile (anti-bot) di form pendaftaran.
  turnstileSiteKey: process.env.TURNSTILE_SITE_KEY || '',
  turnstileSecret: process.env.TURNSTILE_SECRET || '',
  timezone: process.env.TZ_APP || 'Asia/Jakarta',
};
