// Template cetak (A4) untuk Invoice & Kwitansi. Semua data di-escape.
import { calcInvoice } from './documents.js';
import { esc, rupiah, dmy, terbilang } from './format.js';

const STATUS_TEXT = {
  UNPAID: 'BELUM DIBAYAR / UNPAID',
  PARTIAL: 'DIBAYAR SEBAGIAN / PARTIAL',
  PAID: 'LUNAS / PAID',
  VOID: 'DIBATALKAN / VOID',
};

const dash = (v) => (v == null || String(v).trim() === '' ? '-' : esc(v));
const nl2br = (v) => esc(v).replace(/\n/g, '<br>');

function logo(ctx) {
  const src = ctx.assets.logo ? `${ctx.brandBase || "/brand"}/logo?v=${encodeURIComponent(ctx.assets.logo)}` : '/assets/logo-default.jpg';
  return `<img class="logo" src="${src}" alt="${esc(ctx.s.company_name)}">`;
}

export function fileTitle(doc) {
  const name = (doc.fields.student_name || '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().replace(/\s+/g, '_');
  return doc.type === 'invoice'
    ? `Invoice_Pembayaran_Paket_a.n_${name}`
    : `Kwitansi_Pembayaran_Paket_Belajar_${name}`;
}

function invoiceHtml(doc, ctx) {
  const f = doc.fields;
  const s = ctx.s;
  const c = calcInvoice(f);
  const status = doc.voided_at ? 'VOID' : (f.status || 'UNPAID');
  const notes = [...String(s.invoice_notes || '').split('\n'), ...String(f.notes || '').split('\n')].map((n) => n.trim()).filter(Boolean);
  const hasBank = s.bank_name || s.bank_account || s.bank_holder;
  const sig = ctx.assets.signature ? `<img class="sig-img" src="${ctx.brandBase || "/brand"}/signature?v=${encodeURIComponent(ctx.assets.signature)}" alt="">` : '';
  const logoSmall = ctx.assets.logo ? `${ctx.brandBase || "/brand"}/logo?v=${encodeURIComponent(ctx.assets.logo)}` : '/assets/logo-default.jpg';

  return `
<article class="sheet invoice${doc.voided_at ? ' is-void' : ''}">
  <header class="inv-head">
    ${logo(ctx)}
    <div class="inv-company">
      <div class="brand">${esc(s.brand_title)}</div>
      <div class="tag">${esc(s.tagline)}</div>
      <div class="meta">${[s.website && 'Website: ' + esc(s.website), s.email && 'Email: ' + esc(s.email)].filter(Boolean).join(' | ')}</div>
      <div class="meta">${esc(s.service_line)}</div>
    </div>
  </header>
  <div class="bar"><span class="b"></span><span class="g"></span></div>
  <h1 class="inv-title">INVOICE RESMI</h1>
  <p class="inv-sub">Tagihan resmi layanan pembelajaran ${esc(s.company_name)}</p>

  <section class="inv-boxes">
    <div class="box blue">
      <h3>Nomor Invoice</h3>
      <div class="num">${esc(doc.number)}</div>
      <div>Tanggal Invoice: ${esc(dmy(f.inv_date))}</div>
      <div>Jatuh Tempo: ${esc(dmy(f.due_date))}</div>
    </div>
    <div class="box green">
      <h3>Status Pembayaran</h3>
      <div class="num status-${esc(status.toLowerCase())}">${esc(STATUS_TEXT[status] || status)}</div>
      <div>Metode Bayar: ${dash(f.pay_method)}</div>
      ${f.admin_finance ? `<div>Admin Finance: ${esc(f.admin_finance)}</div>` : ''}
    </div>
  </section>

  <h2 class="sec">Data Penerima Invoice</h2>
  <table class="grid kv4">
    <tr><th>Kepada</th><td>${dash(f.bill_to)}</td><th>ID Siswa</th><td>${dash(f.student_id)}</td></tr>
    <tr><th>Nama Siswa</th><td>${dash(f.student_name)}</td><th>Jenjang/Kelas</th><td>${dash(f.grade)}</td></tr>
    <tr><th>Program</th><td>${dash(f.program)}</td><th>Kurikulum</th><td>${dash(f.curriculum)}</td></tr>
    <tr><th>Paket</th><td>${dash(f.package)}</td><th>Periode</th><td>${dash(f.period)}</td></tr>
    <tr><th>No. WhatsApp</th><td>${dash(f.whatsapp)}</td><th>Email</th><td>${dash(f.email)}</td></tr>
    <tr><th>Alamat</th><td>${dash(f.address)}</td><th>NPWP/NIK</th><td>${dash(f.npwp)}</td></tr>
  </table>

  <h2 class="sec">Rincian Tagihan</h2>
  <table class="grid items">
    <thead><tr><th class="c">No.</th><th>Deskripsi Layanan</th><th class="c">Qty</th><th class="r">Harga Satuan</th><th class="r">Diskon</th><th class="r">Subtotal</th></tr></thead>
    <tbody>
      ${c.items.map((it, i) => `<tr>
        <td class="c">${i + 1}</td><td>${nl2br(it.desc)}</td>
        <td class="c">${esc(it.qty)}${it.unit ? ' ' + esc(it.unit) : ''}</td>
        <td class="r">${rupiah(it.price)}</td><td class="r">${rupiah(it.discount)}</td><td class="r">${rupiah(it.subtotal)}</td>
      </tr>`).join('')}
    </tbody>
  </table>
  <table class="grid totals">
    <tr><th>Subtotal</th><td>${rupiah(c.subtotal)}</td></tr>
    <tr><th>Diskon Tambahan</th><td>${rupiah(c.extra_discount)}</td></tr>
    <tr><th>DPP / Dasar Pengenaan Pajak</th><td>${rupiah(c.dpp)}</td></tr>
    <tr><th>PPh 23 (2%)</th><td>${rupiah(c.pph)}</td></tr>
    <tr class="grand"><th>TOTAL TAGIHAN</th><td>${rupiah(c.total)}</td></tr>
  </table>
  <div class="terbilang"><b>Terbilang:</b> ${esc(terbilang(c.total))}</div>

  <h2 class="sec">Informasi Pembayaran &amp; Pajak</h2>
  <div class="bankbox">
    <h4>Rekening Pembayaran</h4>
    ${hasBank ? `<div>Bank: ${dash(s.bank_name)}</div><div>No. Rekening: ${dash(s.bank_account)}</div><div>Atas Nama: ${dash(s.bank_holder)}</div>` : '<div class="warn-print">Rekening belum diisi di Pengaturan.</div>'}
    <div>Kode pembayaran: ${dash(f.payment_code || f.student_id)}</div>
    <div>Kirim bukti transfer ke Admin ${esc(s.company_name)} setelah pembayaran.</div>
  </div>

  <h2 class="sec">Catatan Invoice</h2>
  <ul class="notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>

  <footer class="inv-foot">
    <div class="issued">Diterbitkan oleh,</div>
    <div class="signblock">
      <div class="hormat">Hormat Kami,</div>
      <div class="sigstack"><img class="sig-logo" src="${logoSmall}" alt="">${sig}</div>
      <div class="signame">${dash(s.signer_name)}</div>
      <div class="sigtitle">${esc(s.signer_title)}</div>
    </div>
  </footer>
  ${doc.voided_at ? '<div class="void-mark">DIBATALKAN</div>' : ''}
</article>`;
}

function kwitansiHtml(doc, ctx) {
  const f = doc.fields;
  const s = ctx.s;
  const sig = ctx.assets.signature ? `<img class="kw-sig" src="${ctx.brandBase || "/brand"}/signature?v=${encodeURIComponent(ctx.assets.signature)}" alt="">` : '<div class="kw-sig-space"></div>';
  const stamp = ctx.assets.stamp ? `<img class="kw-stamp" src="${ctx.brandBase || "/brand"}/stamp?v=${encodeURIComponent(ctx.assets.stamp)}" alt="">` : '<div class="kw-stamp-space"></div>';
  return `
<article class="sheet kwitansi${doc.voided_at ? ' is-void' : ''}">
  <header class="kw-head">
    ${logo(ctx)}
    <div class="kw-title"><h1>KWITANSI PEMBAYARAN</h1><p>Official Payment Receipt</p></div>
  </header>
  <div class="bar tall"><span class="b"></span><span class="g"></span></div>
  <table class="grid kw-meta">
    <tr><th>No. Kwitansi</th><td>${esc(doc.number)}</td><th>Tanggal</th><td>${esc(dmy(f.kw_date))}</td></tr>
    <tr><th>Status</th><td>${doc.voided_at ? 'DIBATALKAN' : 'LUNAS'}</td><th>Metode Bayar</th><td>${dash(f.pay_method)}</td></tr>
    <tr><th>No. Invoice</th><td>${dash(f.invoice_ref)}</td><th>Dibuat Oleh</th><td>${dash(f.created_by)}</td></tr>
  </table>

  <section class="kw-amount">
    <div class="lbl">TELAH DITERIMA PEMBAYARAN SEBESAR</div>
    <div class="val">${rupiah(f.amount)}</div>
    <div class="words">Terbilang: ${esc(terbilang(f.amount))}</div>
  </section>

  <h2 class="kw-sec">Rincian Pembayaran</h2>
  <table class="grid kw-detail">
    <tr><th>Diterima dari</th><td>${dash(f.received_from)}</td></tr>
    <tr><th>Nama Siswa</th><td>${dash(f.student_name)}</td></tr>
    <tr><th>ID Siswa</th><td>${dash(f.student_id)}</td></tr>
    <tr><th>Program / Paket</th><td>${dash(f.program_package)}</td></tr>
    <tr><th>Periode Layanan</th><td>${dash(f.period)}</td></tr>
    <tr><th>Keterangan Pembayaran</th><td>${dash(f.payment_note)}</td></tr>
  </table>

  <h2 class="kw-sec">Catatan Resmi</h2>
  <div class="kw-note">${nl2br(s.kwitansi_note)}</div>

  <footer class="kw-sign">
    <div class="col"><div class="role">${esc(s.signer_title)}</div>${sig}<div class="line">(<span></span>)</div><div class="who">${dash(s.signer_name)}</div></div>
    <div class="col">${stamp}<div class="who">Stempel Perusahaan</div></div>
    <div class="col"><div class="role">Pembayar</div><div class="kw-sig-space"></div><div class="line">(<span></span>)</div><div class="who">${dash(f.received_from)}</div></div>
  </footer>
  ${doc.voided_at ? '<div class="void-mark">DIBATALKAN</div>' : ''}
</article>`;
}

export function renderDocBody(doc, ctx) {
  return doc.type === 'invoice' ? invoiceHtml(doc, ctx) : kwitansiHtml(doc, ctx);
}

export function renderPrintPage(doc, ctx, { preview = false, publicView = false } = {}) {
  const title = fileTitle(doc);
  const toolbar = preview ? '' : publicView ? `
<div class="print-toolbar no-print">
  <span class="tb-name">${esc(ctx.s.company_name)} · ${esc(doc.number)}</span>
  <button class="tb-btn primary" type="button" id="btn-print">Unduh PDF / Cetak</button>
</div>
<p class="print-hint no-print">Tips: pilih <b>"Simpan sebagai PDF"</b> di jendela cetak untuk menyimpan dokumen ini.</p>` : `
<div class="print-toolbar no-print">
  <a class="tb-btn ghost" href="/#/riwayat">← Kembali</a>
  <span class="tb-name">${esc(doc.number)}</span>
  <a class="tb-btn ghost" href="/#/buat?edit=${doc.id}">Edit</a>
  <button class="tb-btn primary" type="button" id="btn-print">Unduh PDF / Cetak</button>
</div>
<p class="print-hint no-print">Tips: di jendela cetak pilih <b>"Save as PDF / Simpan sebagai PDF"</b>, ukuran <b>A4</b>, dan matikan <b>Header &amp; Footer</b>.</p>`;
  return `<!DOCTYPE html>
<html lang="id"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
${publicView ? '<meta name="referrer" content="no-referrer">' : ''}
<title>${esc(title)}</title>
<link rel="stylesheet" href="/print.css">
</head><body class="print-body${preview ? ' is-preview' : ''}">
${toolbar}
<main class="paper-wrap">${renderDocBody(doc, ctx)}</main>
${preview ? '' : '<script src="/print.js"></script>'}
</body></html>`;
}
