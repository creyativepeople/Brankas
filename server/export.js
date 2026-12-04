import { db } from './db.js';
import { calcInvoice } from './documents.js';
import { buildXlsx, buildCsv } from './xlsx.js';
import { BULAN, dmy } from './format.js';

const STATUS_LABEL = { UNPAID: 'Belum dibayar', PARTIAL: 'Dibayar sebagian', PAID: 'Lunas', LUNAS: 'Lunas', VOID: 'Dibatalkan' };

// period: "2026-12" (satu bulan) atau "2026" (setahun)
function periodLabel(period) {
  if (/^\d{4}-\d{2}$/.test(period)) return `${BULAN[+period.slice(5) - 1]} ${period.slice(0, 4)}`;
  return `Tahun ${period}`;
}

function rows(type, period) {
  const len = period.length;
  return db.prepare(`SELECT * FROM documents WHERE type = ? AND substr(doc_date, 1, ${len}) = ? ORDER BY doc_date, id`).all(type, period)
    .map((r) => ({ ...r, f: JSON.parse(r.data) }));
}

const INVOICE_COLS = [
  { header: 'No. Invoice', width: 22 }, { header: 'Tanggal', width: 12 }, { header: 'Jatuh Tempo', width: 12 },
  { header: 'ID Siswa', width: 14 }, { header: 'Nama Siswa', width: 26 }, { header: 'Kepada', width: 22 },
  { header: 'Program', width: 32 }, { header: 'Paket', width: 14 }, { header: 'Periode', width: 26 },
  { header: 'Subtotal', width: 15, type: 'money' }, { header: 'Diskon', width: 13, type: 'money' },
  { header: 'PPh 23', width: 12, type: 'money' }, { header: 'Total Tagihan', width: 16, type: 'money' },
  { header: 'Sudah Dibayar', width: 16, type: 'money' }, { header: 'Sisa', width: 15, type: 'money' },
  { header: 'Status', width: 16 }, { header: 'No. WhatsApp', width: 18 }, { header: 'Email', width: 24 },
];

const KW_COLS = [
  { header: 'No. Kwitansi', width: 26 }, { header: 'Tanggal', width: 12 }, { header: 'No. Invoice', width: 22 },
  { header: 'Diterima dari', width: 22 }, { header: 'ID Siswa', width: 14 }, { header: 'Nama Siswa', width: 26 },
  { header: 'Program / Paket', width: 36 }, { header: 'Periode', width: 26 }, { header: 'Metode Bayar', width: 15 },
  { header: 'Keterangan', width: 26 }, { header: 'Jumlah', width: 16, type: 'money' }, { header: 'Status', width: 13 },
];

export function buildExport(period, format) {
  const invs = rows('invoice', period);
  const kws = rows('kwitansi', period);
  const paidMap = new Map();
  for (const r of db.prepare("SELECT invoice_id, SUM(amount) AS s FROM documents WHERE type='kwitansi' AND voided_at IS NULL AND invoice_id IS NOT NULL GROUP BY invoice_id").all()) {
    paidMap.set(r.invoice_id, r.s);
  }

  const invRows = invs.map((r) => {
    const c = calcInvoice(r.f);
    const paid = r.voided_at ? 0 : paidMap.get(r.id) || 0;
    const live = !r.voided_at;
    return [r.number, dmy(r.doc_date), dmy(r.f.due_date), r.student_id, r.student_name, r.f.bill_to || '', r.f.program || '',
      r.f.package || '', r.f.period || '', live ? c.subtotal : 0, live ? c.extra_discount + c.items.reduce((s, i) => s + i.discount, 0) : 0,
      live ? c.pph : 0, live ? r.amount : 0, paid, live ? Math.max(0, r.amount - paid) : 0,
      STATUS_LABEL[r.voided_at ? 'VOID' : r.status] || r.status, r.f.whatsapp || '', r.f.email || ''];
  });
  const kwRows = kws.map((r) => [r.number, dmy(r.doc_date), r.f.invoice_ref || '-', r.party, r.student_id, r.student_name,
    r.f.program_package || '', r.f.period || '', r.f.pay_method || '', r.f.payment_note || '',
    r.voided_at ? 0 : r.amount, r.voided_at ? 'Dibatalkan' : 'Lunas']);

  if (format === 'csv-invoice') return { body: buildCsv(INVOICE_COLS, invRows), ext: 'csv', mime: 'text/csv; charset=utf-8', suffix: 'Invoice' };
  if (format === 'csv-kwitansi') return { body: buildCsv(KW_COLS, kwRows), ext: 'csv', mime: 'text/csv; charset=utf-8', suffix: 'Kwitansi' };

  const liveInv = invs.filter((r) => !r.voided_at);
  const liveKw = kws.filter((r) => !r.voided_at);
  const sum = (a) => a.reduce((s, r) => s + r.amount, 0);
  const label = periodLabel(period);

  // Ringkasan per bulan (berguna untuk export tahunan; untuk bulanan hanya 1 baris)
  const months = period.length === 4 ? Array.from({ length: 12 }, (_, i) => `${period}-${String(i + 1).padStart(2, '0')}`) : [period];
  const perMonth = months.map((m) => {
    const i = liveInv.filter((r) => r.doc_date.startsWith(m));
    const k = liveKw.filter((r) => r.doc_date.startsWith(m));
    return [`${BULAN[+m.slice(5) - 1]} ${m.slice(0, 4)}`, i.length, sum(i), k.length, sum(k)];
  });

  const summary = {
    name: 'Ringkasan',
    title: `Rekap CreyativePay - ${label}`,
    subtitle: `Dibuat ${dmy(new Date().toISOString().slice(0, 10))}. Revenue = total kwitansi (uang yang sudah diterima). Dokumen dibatalkan tidak dihitung.`,
    columns: [
      { header: 'Bulan', width: 20 }, { header: 'Jumlah Invoice', width: 15, type: 'number' }, { header: 'Total Ditagihkan', width: 18, type: 'money' },
      { header: 'Jumlah Kwitansi', width: 15, type: 'number' }, { header: 'Revenue (Diterima)', width: 20, type: 'money' },
    ],
    rows: perMonth,
    totals: { label: 'TOTAL', sums: [1, 2, 3, 4] },
  };

  const programMap = new Map();
  for (const r of liveKw) {
    const key = r.f.program_package || '(Tanpa program)';
    const e = programMap.get(key) || [key, 0, 0];
    e[1] += 1; e[2] += r.amount;
    programMap.set(key, e);
  }
  const programs = {
    name: 'Per Program',
    title: `Revenue per Program - ${label}`,
    columns: [{ header: 'Program / Paket', width: 46 }, { header: 'Jumlah Kwitansi', width: 16, type: 'number' }, { header: 'Revenue', width: 18, type: 'money' }],
    rows: [...programMap.values()].sort((a, b) => b[2] - a[2]),
    totals: { label: 'TOTAL', sums: [1, 2] },
  };

  const body = buildXlsx([
    summary,
    { name: 'Invoice', title: `Daftar Invoice - ${label}`, columns: INVOICE_COLS, rows: invRows, totals: { label: 'TOTAL', sums: [9, 10, 11, 12, 13, 14] } },
    { name: 'Kwitansi', title: `Daftar Kwitansi - ${label}`, columns: KW_COLS, rows: kwRows, totals: { label: 'TOTAL', sums: [10] } },
    programs,
  ]);
  return { body, ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', suffix: 'Rekap' };
}
