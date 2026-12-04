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
  timezone: process.env.TZ_APP || 'Asia/Jakarta',
};
