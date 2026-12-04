import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cpay-reg-'));
process.env.PUBLIC_URL = 'https://pay.contoh.id';
process.env.N8N_EVENTS_URL = 'https://n8n.contoh.id/webhook/x';
const { db } = await import('../server/db.js');
const { saveSettings } = await import('../server/settings.js');
const catalog = await import('../server/catalog.js');
const regs = await import('../server/registrations.js');
const outbox = await import('../server/outbox.js');
const { getDoc } = await import('../server/documents.js');

saveSettings({ registration_open: true, bank_name: 'BCA', bank_account: '123', bank_holder: 'Lembaga', admin_notify_email: 'admin@contoh.id' });
const item = catalog.saveCatalogItem({ program: 'Les Privat Matematika', package: '8 sesi', qty: 8, unit: 'sesi', price: 150000 });
const form = (o = {}) => ({ catalog_id: item.id, student_name: 'Budi Santoso', parent_name: 'Ibu Rina', whatsapp: '0812-3456-7890', email: 'rina@contoh.id', consent: true, ...o });
const sent = [];
const send = async (p) => {
  sent.push(p);
  if (p.account && p.account.create) return { ok: true, whatsapp: 'sent', email: 'sent', account: { status: 'created', username: 'budi.santoso', password: 'rahasia123' } };
  return { ok: true, whatsapp: 'sent', email: 'sent' };
};

test('normalisasi nomor WhatsApp', () => {
  assert.equal(outbox.normalizeWa('0812-3456-7890'), '6281234567890');
  assert.equal(outbox.normalizeWa('+62 812 3456 7890'), '6281234567890');
  assert.equal(outbox.normalizeWa('12345'), '');
});

test('validasi form pendaftaran', () => {
  assert.throws(() => regs.createRegistration(form({ whatsapp: 'abc' })), /WhatsApp/);
  assert.throws(() => regs.createRegistration(form({ email: 'bukan-email' })), /email/);
  assert.throws(() => regs.createRegistration(form({ consent: false })), /persetujuan/);
  assert.throws(() => regs.createRegistration(form({ student_name: '<script>' })), /nama/i);
  assert.throws(() => regs.createRegistration(form({ catalog_id: 999 })), /tidak tersedia/);
});

test('daftar -> invoice otomatis + event terkirim, double submit tidak dobel', async () => {
  const r = regs.createRegistration(form());
  assert.equal(r.amount, 1200000);
  assert.match(r.number, /^INV\//);
  assert.match(r.link, /^\/d\/[A-Za-z0-9_-]{24,}$/);
  const again = regs.createRegistration(form());
  assert.equal(again.duplicate, true);
  assert.equal(again.number, r.number);
  await outbox.processOutbox(send);
  assert.equal(sent.length, 1);
  const ev = sent[0];
  assert.equal(ev.event, 'invoice.created');
  assert.equal(ev.recipient.whatsapp, '6281234567890');
  assert.equal(ev.admin_email, 'admin@contoh.id');
  assert.ok(ev.admin_message.text.includes('Budi Santoso'));
  assert.ok(ev.messages.whatsapp.includes('Rp 1.200.000'));
  assert.ok(ev.messages.whatsapp.includes('https://pay.contoh.id/d/'));
  assert.ok(ev.event_id.startsWith('cpay-'));
  const inv = outbox.docByToken(r.link.slice(3));
  assert.equal(inv.number, r.number);
  assert.equal(outbox.docByToken('x'.repeat(10)), null);
});

test('tandai lunas: cicilan dulu tanpa akun, lunas -> kwitansi + akun LMS dibuat', async () => {
  const reg = regs.listRegistrations().items[0];
  const p1 = regs.markPaid(reg.invoice.id, { amount: 500000 }, null);
  assert.equal(p1.invoice.status, 'PARTIAL');
  await outbox.processOutbox(send);
  assert.equal(sent.at(-1).event, 'payment.received');
  assert.equal(sent.at(-1).account.create, false);
  assert.ok(sent.at(-1).messages.whatsapp.includes('Sisa tagihan'));
  const p2 = regs.markPaid(reg.invoice.id, {}, null);
  assert.equal(p2.kwitansi.amount, 700000);
  assert.equal(p2.invoice.status, 'PAID');
  await outbox.processOutbox(send);
  const ev = sent.at(-1);
  assert.equal(ev.account.create, true);
  assert.equal(ev.account.student.email, 'rina@contoh.id');
  assert.ok(ev.messages.whatsapp.includes('{{AKUN}}'));
  const after = regs.listRegistrations().items[0];
  assert.equal(after.account.status, 'CREATED');
  assert.equal(after.account.username, 'budi.santoso');
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM registrations').all()).includes('rahasia123'), 'password tidak boleh tersimpan');
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM outbox').all()).includes('rahasia123'), 'password tidak boleh tersimpan di log');
  assert.throws(() => regs.markPaid(reg.invoice.id, {}, null), /sudah lunas/);
});

test('gagal kirim -> retry dengan backoff, lalu FAILED', async () => {
  const d = getDoc(1);
  const id = outbox.enqueueDocEvent('document.send', d);
  for (let i = 0; i < 6; i++) {
    db.prepare('UPDATE outbox SET next_at = 0 WHERE id = ?').run(id);
    await outbox.processOutbox(async () => { throw new Error('n8n mati'); });
  }
  const row = db.prepare('SELECT status, attempts, last_error FROM outbox WHERE id = ?').get(id);
  assert.equal(row.status, 'FAILED');
  assert.equal(row.attempts, 6);
  assert.equal(row.last_error, 'n8n mati');
  assert.equal(outbox.retryOutbox(id), true);
  await outbox.processOutbox(send);
  assert.equal(db.prepare('SELECT status FROM outbox WHERE id = ?').get(id).status, 'SENT');
});

test('anti-spam: maksimal 3 pendaftaran per nomor per hari', () => {
  regs.createRegistration(form({ student_name: 'Anak Dua' }));
  regs.createRegistration(form({ student_name: 'Anak Tiga' }));
  assert.throws(() => regs.createRegistration(form({ student_name: 'Anak Empat' })), /beberapa kali/);
});

test('pendaftaran ditutup', () => {
  saveSettings({ registration_open: false });
  assert.throws(() => regs.createRegistration(form({ whatsapp: '081299998888' })), /ditutup/);
});
