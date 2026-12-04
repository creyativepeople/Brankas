import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cpay-test-'));
const { terbilang, rupiah } = await import('../server/format.js');
const { calcInvoice, cleanFields, createDoc, getDoc, voidDoc, stats, DocError } = await import('../server/documents.js');
const { buildXlsx, buildCsv } = await import('../server/xlsx.js');

test('terbilang sesuai contoh invoice Creya Edu', () => {
  assert.equal(terbilang(2952000), 'Dua Juta Sembilan Ratus Lima Puluh Dua Ribu Rupiah');
  assert.equal(terbilang(1000), 'Seribu Rupiah');
  assert.equal(terbilang(111111), 'Seratus Sebelas Ribu Seratus Sebelas Rupiah');
  assert.equal(terbilang(0), 'Nol Rupiah');
  assert.equal(rupiah(3280000), 'Rp 3.280.000');
});

test('kalkulasi invoice sama dengan PDF contoh (16 sesi x 205rb, diskon 328rb)', () => {
  const c = calcInvoice({ items: [{ qty: 16, price: 205000, discount: 0 }, { qty: 1, price: 0, discount: 0 }], extra_discount: 328000, pph23: false });
  assert.equal(c.subtotal, 3280000);
  assert.equal(c.dpp, 2952000);
  assert.equal(c.total, 2952000);
  const p = calcInvoice({ items: [{ qty: 1, price: 1000000, discount: 0 }], extra_discount: 0, pph23: true });
  assert.equal(p.pph, 20000);
  assert.equal(p.total, 980000);
});

test('cleanFields membuang field asing & nilai berbahaya', () => {
  const f = cleanFields('invoice', { student_name: ' Budi ', evil: 'x', status: 'hacked', extra_discount: '-5', items: [{ desc: 'a', qty: 2, price: '150.000' }] }, { partial: true });
  assert.equal(f.student_name, 'Budi');
  assert.equal(f.evil, undefined);
  assert.equal(f.status, undefined);
  assert.equal(f.extra_discount, undefined);
  assert.equal(f.items[0].price, 150000);
});

test('alur invoice -> kwitansi sebagian -> lunas, revenue dihitung dari kwitansi', () => {
  const inv = createDoc('invoice', { student_name: 'Uji', items: [{ desc: 'Les', qty: 4, price: 250000 }] }, null);
  assert.match(inv.number, /^INV\/CE\/\d{4}\/0001$/);
  assert.equal(inv.amount, 1000000);
  createDoc('kwitansi', { invoice_id: inv.id, amount: 400000 }, null);
  assert.equal(getDoc(inv.id).status, 'PARTIAL');
  const kw2 = createDoc('kwitansi', { invoice_ref: inv.number }, null);
  assert.equal(kw2.amount, 600000);
  assert.equal(getDoc(inv.id).status, 'PAID');
  assert.throws(() => voidDoc(inv.id, null), DocError);
  voidDoc(kw2.id, null);
  assert.equal(getDoc(inv.id).status, 'PARTIAL');
  assert.equal(stats(inv.doc_date.slice(0, 7)).revenue_month, 400000);
});

test('nomor duplikat ditolak', () => {
  const a = createDoc('invoice', { student_name: 'A', items: [{ desc: 'x', qty: 1, price: 1 }] }, null);
  assert.throws(() => createDoc('invoice', { inv_number: a.number, student_name: 'B', items: [{ desc: 'x', qty: 1, price: 1 }] }, null), /sudah dipakai/);
});

test('xlsx adalah zip valid dengan CRC benar', () => {
  const buf = buildXlsx([{ name: 'S', columns: [{ header: 'A' }, { header: 'B', type: 'money' }], rows: [['x', 1000]], totals: { label: 'T', sums: [1] } }]);
  assert.equal(buf.readUInt32LE(0), 0x04034b50);
  const nameLen = buf.readUInt16LE(26);
  const compLen = buf.readUInt32LE(18);
  const data = zlib.inflateRawSync(buf.subarray(30 + nameLen, 30 + nameLen + compLen));
  assert.equal(data.length, buf.readUInt32LE(22));
  assert.match(data.toString(), /Types/);
});

test('CSV menetralkan formula injection', () => {
  const csv = buildCsv([{ header: 'Nama' }], [['=HYPERLINK("http://x")'], ['+1'], ['Budi']]);
  assert.match(csv, /'=HYPERLINK/);
  assert.match(csv, /'\+1/);
});
