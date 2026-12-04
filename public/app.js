/* CreyativePay — frontend (vanilla JS, tanpa dependency) */

// ================= Utilitas aman (auto-escape) =================
const RAW = Symbol('raw');
const raw = (s) => ({ [RAW]: String(s) });
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function renderVal(v) {
  if (v == null || v === false) return '';
  if (Array.isArray(v)) return v.map(renderVal).join('');
  if (typeof v === 'object' && RAW in v) return v[RAW];
  return esc(v);
}
function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => { out += s; if (i < vals.length) out += renderVal(vals[i]); });
  return raw(out);
}
const mount = (el, tpl) => { el.innerHTML = tpl[RAW]; };
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const rupiah = (n) => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
const fmtNum = (n) => (n === '' || n == null ? '' : Math.round(Number(n) || 0).toLocaleString('id-ID'));
const parseMoney = (s) => { const d = String(s ?? '').replace(/[^\d]/g, ''); return d ? Number(d) : 0; };
const dmy = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const longDate = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? `${iso.slice(8)} ${BULAN[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}` : '');
const monthLabel = (ym) => `${BULAN[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
const compact = (n) => {
  const v = Math.abs(n);
  if (v >= 1e9) return (n / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' M';
  if (v >= 1e6) return (n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt';
  if (v >= 1e3) return (n / 1e3).toLocaleString('id-ID', { maximumFractionDigits: 0 }) + ' rb';
  return String(n);
};

const SAT = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas'];
function words(n) {
  if (n < 12) return SAT[n];
  if (n < 20) return words(n - 10) + ' Belas';
  if (n < 100) return words(Math.floor(n / 10)) + ' Puluh' + (n % 10 ? ' ' + words(n % 10) : '');
  if (n < 200) return 'Seratus' + (n - 100 ? ' ' + words(n - 100) : '');
  if (n < 1000) return words(Math.floor(n / 100)) + ' Ratus' + (n % 100 ? ' ' + words(n % 100) : '');
  if (n < 2000) return 'Seribu' + (n - 1000 ? ' ' + words(n - 1000) : '');
  for (const [v, name] of [[1e12, 'Triliun'], [1e9, 'Miliar'], [1e6, 'Juta'], [1e3, 'Ribu']]) {
    if (n >= v) return words(Math.floor(n / v)) + ' ' + name + (n % v ? ' ' + words(n % v) : '');
  }
  return '';
}
const terbilang = (n) => { n = Math.round(Math.abs(Number(n) || 0)); return n ? words(n).replace(/\s+/g, ' ').trim() + ' Rupiah' : 'Nol Rupiah'; };

// ================= State global =================
const app = { me: null, students: [], route: '', compose: null };
const STATUS = { UNPAID: 'Belum dibayar', PARTIAL: 'Dibayar sebagian', PAID: 'Lunas', LUNAS: 'Lunas', VOID: 'Dibatalkan' };

// ================= API =================
async function api(method, url, body) {
  const opt = { method, credentials: 'same-origin', headers: {} };
  if (method !== 'GET') opt.headers['X-CSRF-Token'] = app.me ? app.me.csrf : '';
  if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  let r;
  try { r = await fetch(url, opt); } catch { throw new Error('Koneksi internet bermasalah. Coba lagi.'); }
  if (r.status === 401) { location.href = '/login'; throw new Error('Sesi habis.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Gagal (${r.status}).`), { status: r.status });
  return j;
}

// ================= Toast =================
function toast(msg, type = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span>${type === 'err' ? '⚠️' : type === 'info' ? '💡' : '✅'}</span><span>${esc(msg)}</span>`;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 320); }, type === 'err' ? 5200 : 3200);
}

// ================= Modal (pop-up tengah) =================
function openModal({ title, body, foot = '', size = '', onOpen }) {
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `<div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="modal-head"><div class="lights" aria-hidden="true"><span class="l-red"></span><span class="l-yellow"></span><span class="l-green"></span></div><h2>${esc(title)}</h2><button class="btn sm ghost" data-close type="button" aria-label="Tutup">✕</button></div>
    <div class="modal-body">${renderVal(body)}</div>
    ${foot ? `<div class="modal-foot">${renderVal(foot)}</div>` : ''}
  </div>`;
  const prevFocus = document.activeElement;
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); if (prevFocus && prevFocus.focus) prevFocus.focus(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  back.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(back);
  const first = back.querySelector('input, select, textarea, button.primary, .modal-body button, [data-close]');
  if (first) first.focus();
  const m = { el: back, close };
  if (onOpen) onOpen(m);
  return m;
}

function confirmModal({ title, message, okText = 'Ya, lanjutkan', danger = false, input = null }) {
  return new Promise((resolve) => {
    let done = false;
    const m = openModal({
      title, size: 'sm',
      body: html`<p>${message}</p>${input ? html`<div class="field"><label for="cm-input">${input}</label><input id="cm-input" maxlength="200"></div>` : ''}`,
      foot: html`<button class="btn ghost" data-close type="button">Batal</button><button class="btn ${danger ? 'danger' : 'primary'}" id="cm-ok" type="button">${okText}</button>`,
    });
    $('#cm-ok', m.el).addEventListener('click', () => { done = true; const v = input ? $('#cm-input', m.el).value : true; m.close(); resolve(v); });
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); if (!done) resolve(null); } });
    obs.observe(document.body, { childList: true });
  });
}

// ================= Tooltip (posisi pintar, aman di HP) =================
const tipEl = document.createElement('div');
tipEl.className = 'tooltip';
tipEl.setAttribute('role', 'tooltip');
document.body.appendChild(tipEl);
let tipTarget = null;
function showTip(t) {
  tipTarget = t;
  tipEl.textContent = t.dataset.tip;
  tipEl.classList.add('show');
  const r = t.getBoundingClientRect();
  const w = tipEl.offsetWidth; const h = tipEl.offsetHeight;
  let left = r.left + r.width / 2 - w / 2;
  left = Math.max(8, Math.min(left, innerWidth - w - 8));
  let top = r.top - h - 8;
  if (top < 40) top = r.bottom + 8;
  tipEl.style.left = left + 'px';
  tipEl.style.top = top + 'px';
}
function hideTip() { tipTarget = null; tipEl.classList.remove('show'); }
document.addEventListener('mouseover', (e) => { const t = e.target.closest('[data-tip]'); if (t && t !== tipTarget) showTip(t); else if (!t && tipTarget) hideTip(); });
document.addEventListener('focusin', (e) => { const t = e.target.closest('[data-tip]'); if (t) showTip(t); });
document.addEventListener('focusout', hideTip);
document.addEventListener('click', (e) => { const t = e.target.closest('.tip'); if (t) { e.preventDefault(); tipTarget === t ? hideTip() : showTip(t); } });
addEventListener('scroll', hideTip, { passive: true });
const tip = (text) => html`<button type="button" class="tip" data-tip="${text}" aria-label="${text}">?</button>`;

// ================= Panduan =================
const GUIDE = {
  mulai: {
    label: '🚀 Mulai cepat',
    steps: [
      ['⚙️', 'Lengkapi Pengaturan sekali saja', 'Isi rekening bank, nama penandatangan, lalu unggah logo, tanda tangan, dan stempel. Semua dokumen otomatis pakai data ini.'],
      ['✍️', 'Pilih "Mau bikin apa?"', 'Di menu Buat Dokumen, klik tab Invoice (tagihan) atau Kwitansi (bukti sudah bayar).'],
      ['✨', 'Ketik santai ke Asisten AI', 'Contoh: "invoice buat Budi, les privat matematika 8 sesi 150rb, jatuh tempo minggu depan". Form langsung keisi.'],
      ['👀', 'Cek, lalu Simpan & Terbitkan', 'Klik Pratinjau untuk lihat hasil cetak. Kalau sudah oke, Simpan. Nomor dokumen dibuat otomatis.'],
      ['📄', 'Unduh PDF', 'Di halaman dokumen klik "Unduh PDF / Cetak", lalu pilih "Simpan sebagai PDF".'],
    ],
  },
  invoice: {
    label: '🧾 Invoice',
    steps: [
      ['🧾', 'Invoice = tagihan', 'Dikirim ke orang tua/siswa SEBELUM bayar. Statusnya "Belum dibayar" sampai kwitansinya terbit.'],
      ['👨‍🎓', 'Data siswa diingat', 'Ketik nama siswa yang pernah dibuatkan dokumen, kontaknya terisi sendiri. Siswa baru dapat ID otomatis (mis. CE-SIS-0014).'],
      ['🧮', 'Rincian tagihan', 'Qty × Harga − Diskon = Subtotal. Diskon tambahan memotong total. Tombol 5%/10% menghitung otomatis.'],
      ['🏛️', 'PPh 23 (2%)', 'Nyalakan hanya kalau yang bayar perusahaan/instansi yang memotong pajak. Untuk orang tua biasa, biarkan mati.'],
    ],
  },
  kwitansi: {
    label: '✅ Kwitansi',
    steps: [
      ['✅', 'Kwitansi = bukti sudah bayar', 'Terbitkan setelah uang masuk. Nominal kwitansi dihitung sebagai REVENUE di dashboard.'],
      ['🔗', 'Ambil dari invoice', 'Pilih invoice di kolom paling atas, semua data terisi sendiri dan status invoice jadi Lunas otomatis.'],
      ['💸', 'Bayar sebagian (cicilan)', 'Isi jumlah yang dibayar. Invoice jadi "Dibayar sebagian" dan sisanya tetap terlihat di dashboard.'],
    ],
  },
  daftar: {
    label: '🌐 Pendaftaran',
    steps: [
      ['📚', 'Isi katalog harga', 'Di Pengaturan → Katalog program & harga, tambahkan program dan paketnya. Harga ini otomatis jadi rincian invoice.'],
      ['🔗', 'Bagikan link form', 'Buka form di Pengaturan, lalu bagikan link dari menu Pendaftar ke Instagram, WhatsApp, atau website.'],
      ['📲', 'Invoice terkirim sendiri', 'Begitu peserta daftar, invoice dibuat dan dikirim ke WhatsApp & email mereka. Admin dapat ringkasan via email.'],
      ['✅', 'Sudah transfer? Klik Lunas', 'Di menu Pendaftar klik ✅ Lunas. Kwitansi terbit, terkirim ke peserta, dan akun belajarnya dibuatkan otomatis.'],
      ['📡', 'Pantau pengiriman', 'Kolom Kirim menunjukkan pesan sudah terkirim atau gagal. Yang gagal bisa dicoba lagi dari Pengaturan.'],
    ],
  },
  data: {
    label: '📊 Rekap & Data',
    steps: [
      ['📊', 'Dashboard', 'Lihat jumlah invoice & kwitansi, revenue bulan ini, dan tagihan yang belum dibayar.'],
      ['📥', 'Export rekap', 'Di Riwayat klik Export. Pilih bulan atau tahun. File Excel berisi Ringkasan, Invoice, Kwitansi, dan Per Program.'],
      ['🚫', 'Batalkan, bukan hapus', 'Dokumen salah? Klik Batalkan. Data tetap tersimpan untuk jejak audit, tapi tidak dihitung lagi.'],
      ['💾', 'Backup', 'Di Pengaturan ada tombol Unduh Backup Database. Simpan rutin, misalnya tiap akhir bulan.'],
    ],
  },
};
function openGuide(start = 'mulai') {
  const tabs = Object.entries(GUIDE).map(([k, g]) => html`<button type="button" data-g="${k}" aria-selected="${k === start}">${g.label}</button>`);
  const m = openModal({
    title: 'Panduan CreyativePay', size: 'wide',
    body: html`<div class="seg small guide-tabs" role="tablist">${tabs}</div><div id="guide-body"></div>`,
    foot: html`<span class="muted grow">Ikon <span class="tip" aria-hidden="true">?</span> di samping kolom = penjelasan singkat. Arahkan kursor atau ketuk.</span><button class="btn primary" data-close type="button">Siap, paham!</button>`,
  });
  const show = (k) => {
    $$('[data-g]', m.el).forEach((b) => b.setAttribute('aria-selected', String(b.dataset.g === k)));
    mount($('#guide-body', m.el), html`<div class="guide-steps">${GUIDE[k].steps.map(([ic, t, d]) => html`<div class="guide-step"><div class="gs-ic">${ic}</div><div><b>${t}</b><p>${d}</p></div></div>`)}</div>`);
  };
  $$('[data-g]', m.el).forEach((b) => b.addEventListener('click', () => show(b.dataset.g)));
  show(start);
}

// ================= Router =================
const views = { dashboard: viewDashboard, buat: viewBuat, riwayat: viewRiwayat, pendaftar: viewPendaftar, pengaturan: viewPengaturan };
const TITLES = { dashboard: 'Dashboard', buat: 'Buat Dokumen', riwayat: 'Riwayat & Export', pendaftar: 'Pendaftar', pengaturan: 'Pengaturan' };
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  return { name: views[path] ? path : 'dashboard', params: new URLSearchParams(qs || '') };
}
async function route() {
  const { name, params } = parseHash();
  app.route = name;
  $$('[data-route]').forEach((a) => a.classList.toggle('active', a.dataset.route === name));
  $('#win-title').textContent = TITLES[name];
  document.title = `${TITLES[name]} · CreyativePay`;
  $$('.ai-fab').forEach((f) => f.remove());
  // Tiap navigasi dapat wadah baru: view lama yang selesai belakangan hanya menulis ke wadah yang sudah dilepas.
  const main = $('#view');
  const view = document.createElement('div');
  view.className = 'view-inner';
  main.replaceChildren(view);
  try { await views[name](view, params); } catch (e) { if (view.isConnected) mount(view, html`<div class="empty"><div class="e-ic">😵</div>${e.message}</div>`); }
  if (view.isConnected) main.focus({ preventScroll: true });
}

// ================= DASHBOARD =================
async function viewDashboard(view, params) {
  const month = params.get('m') || app.me.today.slice(0, 7);
  const [s, me] = await Promise.all([api('GET', `/api/stats?month=${encodeURIComponent(month)}`), api('GET', '/api/me')]);
  app.me.reg_counts = me.reg_counts;
  updateRegBadge();
  const rc = me.reg_counts;
  const st = app.me.settings;
  const missing = [];
  if (!st.bank_account) missing.push('rekening bank');
  if (!st.signer_name) missing.push('nama penandatangan');
  if (!app.me.assets.signature) missing.push('tanda tangan');
  if (!app.me.assets.stamp) missing.push('stempel');
  const delta = s.revenue_prev_month ? Math.round(((s.revenue_month - s.revenue_prev_month) / s.revenue_prev_month) * 100) : null;
  const isThisMonth = month === app.me.today.slice(0, 7);

  mount(view, html`
    <div class="page-head">
      <div><h1>Halo, <span class="grad-text">${app.me.user.name}</span> 👋</h1><p>Ringkasan ${isThisMonth ? 'bulan ini' : 'bulan'} · ${monthLabel(month)}</p></div>
      <div class="actions">
        <label class="sr-only" for="dash-month">Pilih bulan</label>
        <input type="month" id="dash-month" value="${month}" max="${app.me.today.slice(0, 7)}" data-tip="Ganti bulan untuk melihat rekap bulan lain">
        <a class="btn primary" href="#/buat?type=invoice">🧾 Buat Invoice</a>
        <a class="btn" href="#/buat?type=kwitansi">✅ Buat Kwitansi</a>
      </div>
    </div>

    ${missing.length ? html`<div class="banner"><span class="b-ic">🧩</span><div class="b-main"><b>Lengkapi data sekali, dokumen langsung rapi</b><small>Masih kosong: ${missing.join(', ')}.</small></div><a class="btn sm primary" href="#/pengaturan">Lengkapi sekarang</a></div>` : ''}

    ${rc.unpaid ? html`<a class="banner reg-banner" href="#/pendaftar"><span class="b-ic">📝</span><div class="b-main"><b>${rc.unpaid} pendaftar online belum bayar${rc.today ? html` · ${rc.today} daftar hari ini` : ''}</b><small>Kalau sudah ada yang transfer, klik ✅ Lunas di menu Pendaftar. Kwitansi &amp; akun belajar dikirim otomatis.</small></div><span class="btn sm">Lihat →</span></a>` : ''}

    <section class="tiles">
      <div class="card tile hero hover">
        <span class="t-ico">💰</span>
        <div class="t-label">Revenue ${isThisMonth ? 'bulan ini' : monthLabel(month)} ${tip('Total uang yang sudah diterima = jumlah semua kwitansi yang terbit di bulan ini (yang dibatalkan tidak dihitung).')}</div>
        <div class="t-value">${rupiah(s.revenue_month)}</div>
        <div class="t-foot">${delta == null ? 'Belum ada data bulan lalu' : html`<span class="delta">${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta)}%</span> dibanding bulan lalu`}</div>
      </div>
      <div class="card tile hover">
        <span class="t-ico">🧾</span>
        <div class="t-label">Invoice dibuat ${tip('Jumlah invoice (tagihan) yang diterbitkan bulan ini.')}</div>
        <div class="t-value">${s.invoices_month}</div>
        <div class="t-foot">Nilai tagihan ${rupiah(s.invoiced_month)}</div>
      </div>
      <div class="card tile hover">
        <span class="t-ico">✅</span>
        <div class="t-label">Kwitansi terbit ${tip('Jumlah kwitansi (bukti bayar) yang diterbitkan bulan ini.')}</div>
        <div class="t-value">${s.kwitansi_month}</div>
        <div class="t-foot">Total sepanjang waktu: ${s.kwitansi_all}</div>
      </div>
      <div class="card tile hover">
        <span class="t-ico">⏳</span>
        <div class="t-label">Belum dibayar ${tip('Sisa tagihan dari semua invoice yang belum lunas (semua bulan). Lewat jatuh tempo = sudah melewati tanggal jatuh tempo.')}</div>
        <div class="t-value">${rupiah(s.outstanding_amount)}</div>
        <div class="t-foot">${s.outstanding_count} invoice${s.overdue_count ? html` · <span class="badge overdue">${s.overdue_count} lewat jatuh tempo</span>` : ''}</div>
      </div>
    </section>

    <div class="dash-grid">
      <section class="card">
        <div class="card-head"><h2>Revenue 12 bulan terakhir</h2>${tip('Arahkan kursor/ketuk batang untuk melihat angka. Batang paling gelap = bulan yang dipilih.')}<span class="grow"></span><button class="btn sm ghost" id="toggle-table" type="button">Lihat tabel</button></div>
        <div class="chart-wrap chart" id="chart"></div>
        <div id="chart-table" hidden></div>
      </section>
      <section class="card">
        <div class="card-head"><h2>Aktivitas terbaru</h2><span class="grow"></span><a class="btn sm ghost" href="#/riwayat">Semua →</a></div>
        <div class="list">
          ${s.recent.length ? s.recent.map(docListItem) : html`<div class="empty"><div class="e-ic">🪄</div>Belum ada dokumen. Yuk bikin invoice pertama!</div>`}
        </div>
        ${s.top_programs.length ? html`<div class="card-head mt16"><h3>Program terlaris bulan ini</h3></div>
          <table class="data-table"><tbody>${s.top_programs.map((p) => html`<tr><td>${p.program}</td><td class="r">${p.n}×</td><td class="r"><b>${rupiah(p.s)}</b></td></tr>`)}</tbody></table>` : ''}
      </section>
    </div>
  `);

  $('#dash-month').addEventListener('change', (e) => { if (e.target.value) location.hash = `#/dashboard?m=${e.target.value}`; });
  drawRevenueChart($('#chart'), s.series, month);
  mount($('#chart-table'), html`<table class="data-table"><thead><tr><th>Bulan</th><th class="r">Invoice</th><th class="r">Kwitansi</th><th class="r">Revenue</th></tr></thead>
    <tbody>${s.series.map((r) => html`<tr><td>${monthLabel(r.month)}</td><td class="r">${r.invoices}</td><td class="r">${r.kwitansi}</td><td class="r">${rupiah(r.revenue)}</td></tr>`)}</tbody></table>`);
  $('#toggle-table').addEventListener('click', (e) => {
    const t = $('#chart-table'); const c = $('#chart');
    const showTable = t.hidden;
    t.hidden = !showTable; c.hidden = showTable;
    e.target.textContent = showTable ? 'Lihat grafik' : 'Lihat tabel';
  });
}

function docListItem(d) {
  const inv = d.type === 'invoice';
  const st = d.voided_at ? 'VOID' : d.status;
  return html`<a class="list-item" href="/print/${d.id}" target="_blank" rel="noopener">
    <span class="li-ic ${inv ? 'inv' : 'kw'}">${inv ? '🧾' : '✅'}</span>
    <span class="li-main"><b>${d.student_name || '-'}</b><small>${d.number} · ${dmy(d.doc_date)}</small></span>
    <span class="li-right"><span class="li-amt">${rupiah(d.amount)}</span><br><span class="badge ${st.toLowerCase()}">${STATUS[st] || st}</span></span>
  </a>`;
}

function drawRevenueChart(el, series, current) {
  const W = 640, H = 240, L = 58, R = 8, T = 14, B = 28;
  const max = Math.max(...series.map((s) => s.revenue), 0);
  const niceStep = (v) => { if (v <= 0) return 1e6; const p = 10 ** Math.floor(Math.log10(v)); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
  const step = niceStep(max / 4);
  const top = Math.max(step * 4, step * Math.ceil(max / step));
  const ih = H - T - B, iw = W - L - R;
  const bw = iw / series.length;
  const barW = Math.min(30, bw - 8);
  const y = (v) => T + ih - (v / top) * ih;
  const ticks = [];
  for (let v = 0; v <= top + 1; v += step) ticks.push(v);
  const bar = (x, yy, w, h) => {
    if (h <= 0) return '';
    const r = Math.min(4, h, w / 2);
    return `M${x},${yy + h}L${x},${yy + r}Q${x},${yy} ${x + r},${yy}L${x + w - r},${yy}Q${x + w},${yy} ${x + w},${yy + r}L${x + w},${yy + h}Z`;
  };
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik revenue 12 bulan terakhir">
    <defs>
      <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7ccbef"/><stop offset="1" stop-color="#b9e2f5"/></linearGradient>
      <linearGradient id="barGradStrong" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2196cf"/><stop offset="1" stop-color="#5aa236"/></linearGradient>
    </defs>
    ${ticks.map((v) => `<line class="grid-line" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="axis-text" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v ? compact(v) : '0'}</text>`).join('')}
    ${series.map((s, i) => {
      const x = L + i * bw + (bw - barW) / 2;
      const h = (s.revenue / top) * ih;
      return `<g data-i="${i}"><rect class="hit" x="${L + i * bw}" y="${T}" width="${bw}" height="${ih}"/>
        <path class="bar${s.month === current ? ' current' : ''}" d="${bar(x, y(s.revenue), barW, h)}"/>
        <text class="axis-text" x="${x + barW / 2}" y="${H - 8}" text-anchor="middle">${BLN[+s.month.slice(5) - 1]}</text></g>`;
    }).join('')}
  </svg><div class="chart-tip" hidden></div>`;
  el.innerHTML = svg;
  const tipBox = $('.chart-tip', el);
  const svgEl = $('svg', el);
  const show = (g) => {
    $$('g.on', svgEl).forEach((x) => x.classList.remove('on'));
    g.classList.add('on');
    const s = series[+g.dataset.i];
    tipBox.innerHTML = `<b>${esc(monthLabel(s.month))}</b>Revenue ${esc(rupiah(s.revenue))}<br>${s.invoices} invoice · ${s.kwitansi} kwitansi`;
    const box = svgEl.getBoundingClientRect();
    const scale = box.width / W;
    const i = +g.dataset.i;
    tipBox.style.left = Math.max(70, Math.min(box.width - 70, (L + i * bw + bw / 2) * scale)) + 'px';
    tipBox.style.top = Math.max(40, y(s.revenue) * scale) + 'px';
    tipBox.hidden = false;
  };
  $$('g[data-i]', svgEl).forEach((g) => {
    g.addEventListener('mouseenter', () => show(g));
    g.addEventListener('click', () => show(g));
  });
  svgEl.addEventListener('mouseleave', () => { tipBox.hidden = true; $$('g.on', svgEl).forEach((x) => x.classList.remove('on')); });
}

// ================= BUAT DOKUMEN =================
const today = () => app.me.today;
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const blankItem = () => ({ desc: '', qty: 1, unit: 'sesi', price: 0, discount: 0 });
function blankInvoice() {
  const s = app.me.settings;
  return {
    inv_number: '', inv_date: today(), due_date: addDays(today(), Number(s.due_days || 0)), status: 'UNPAID',
    pay_method: s.default_pay_method || 'Transfer Bank', admin_finance: s.admin_finance || '',
    bill_to: '', student_id: '', student_name: '', grade: '', program: '', curriculum: '', package: '', period: '',
    whatsapp: '', email: '', address: '', npwp: '', items: [blankItem()], extra_discount: 0, pph23: false, notes: '', payment_code: '',
  };
}
function blankKwitansi() {
  const s = app.me.settings;
  return {
    kw_number: '', kw_date: today(), invoice_ref: '', invoice_id: null, pay_method: 'Transfer', created_by: s.kw_created_by || '',
    amount: 0, received_from: '', student_name: '', student_id: '', program_package: '', period: '', payment_note: s.kwitansi_payment_note || '',
  };
}
function newCompose() {
  return { mode: 'invoice', invoice: blankInvoice(), kwitansi: blankKwitansi(), edit: null, chat: [], suggest: {} };
}
function saveDraft() {
  try { sessionStorage.setItem('cpay-draft', JSON.stringify({ ...app.compose, chat: app.compose.chat.slice(-20) })); } catch { /* penuh/diblokir */ }
}
function loadDraft() {
  try { const d = JSON.parse(sessionStorage.getItem('cpay-draft') || 'null'); if (d && d.invoice && d.kwitansi) return d; } catch { /* abaikan */ }
  return null;
}

const LABELS = {
  inv_number: 'No. Invoice', inv_date: 'Tanggal invoice', due_date: 'Jatuh tempo', status: 'Status', pay_method: 'Metode bayar',
  admin_finance: 'Admin finance', bill_to: 'Kepada', student_id: 'ID siswa', student_name: 'Nama siswa', grade: 'Jenjang/kelas',
  program: 'Program', curriculum: 'Kurikulum', package: 'Paket', period: 'Periode', whatsapp: 'WhatsApp', email: 'Email',
  address: 'Alamat', npwp: 'NPWP/NIK', items: 'Rincian tagihan', extra_discount: 'Diskon tambahan', pph23: 'PPh 23', notes: 'Catatan',
  payment_code: 'Kode pembayaran', kw_number: 'No. Kwitansi', kw_date: 'Tanggal', invoice_ref: 'No. Invoice', invoice_id: 'Invoice',
  created_by: 'Dibuat oleh', amount: 'Jumlah', received_from: 'Diterima dari', program_package: 'Program/paket', payment_note: 'Keterangan',
};

function calcInvoice(f) {
  const items = (f.items || []).map((it) => ({ ...it, subtotal: Math.max(0, Math.round((Number(it.qty) || 0) * (Number(it.price) || 0)) - (Number(it.discount) || 0)) }));
  const subtotal = items.reduce((s, it) => s + it.subtotal, 0);
  const extra = Math.min(Number(f.extra_discount) || 0, subtotal);
  const dpp = subtotal - extra;
  const pph = f.pph23 ? Math.round(dpp * 0.02) : 0;
  return { items, subtotal, extra, dpp, pph, total: dpp - pph };
}

// ---- helper render field ----
function fld(state, o) {
  const id = 'f-' + o.name;
  const v = state[o.name] ?? '';
  const label = html`<label for="${id}">${o.label}${o.req ? html`<span class="req">*</span>` : ''}${o.tip ? tip(o.tip) : ''}</label>`;
  let input;
  if (o.type === 'select') {
    input = html`<select id="${id}" data-f="${o.name}">${o.opts.map(([val, lab]) => html`<option value="${val}" ${String(v) === String(val) ? raw('selected') : ''}>${lab}</option>`)}</select>`;
  } else if (o.type === 'textarea') {
    input = html`<textarea id="${id}" data-f="${o.name}" maxlength="${o.max || 500}" placeholder="${o.ph || ''}" rows="${o.rows || 2}">${v}</textarea>`;
  } else if (o.money) {
    input = html`<div class="input-group"><span class="prefix">Rp</span><input id="${id}" class="money" data-f="${o.name}" data-money inputmode="numeric" autocomplete="off" value="${v ? fmtNum(v) : ''}" placeholder="0"></div>`;
  } else {
    input = html`<input id="${id}" data-f="${o.name}" type="${o.type || 'text'}" value="${v}" maxlength="${o.max || 160}" placeholder="${o.ph || ''}" ${o.list ? raw(`list="${o.list}"`) : ''} ${o.ro ? raw('readonly') : ''} ${o.inputmode ? raw(`inputmode="${o.inputmode}"`) : ''} autocomplete="${o.ac || 'off'}">`;
  }
  return html`<div class="field ${o.span ? 'span2' : ''}">${label}${input}${o.hint ? html`<span class="hint">${o.hint}</span>` : ''}${o.after || ''}</div>`;
}

const PAY_METHODS = ['Transfer Bank', 'Transfer', 'QRIS', 'Tunai', 'Virtual Account', 'E-Wallet'];

function invoiceForm(f, sug) {
  const s = app.me.settings;
  return html`
  <section class="card">
    <div class="card-head"><span class="num-badge">1</span><h2>Info invoice</h2>${tip('Nomor invoice dibuat otomatis berurutan saat disimpan. Isi manual hanya kalau perlu nomor khusus.')}</div>
    <div class="fgrid three">
      ${fld(f, { name: 'inv_number', label: 'No. Invoice', ph: sug.number ? `Otomatis: ${sug.number}` : 'Otomatis', tip: 'Kosongkan = dibuat otomatis, contoh INV/CE/2026/0019.' })}
      ${fld(f, { name: 'inv_date', label: 'Tanggal invoice', type: 'date', req: true })}
      ${fld(f, { name: 'due_date', label: 'Jatuh tempo', type: 'date', tip: 'Batas akhir pembayaran. Default diatur di Pengaturan.', after: html`<div class="chips flat"><button type="button" class="chip" data-due="0">Hari ini</button><button type="button" class="chip" data-due="7">+7 hari</button><button type="button" class="chip" data-due="14">+14 hari</button></div>` })}
      ${fld(f, { name: 'status', label: 'Status bayar', type: 'select', opts: [['UNPAID', 'Belum dibayar'], ['PARTIAL', 'Dibayar sebagian'], ['PAID', 'Lunas']], tip: 'Otomatis berubah jadi Lunas saat kwitansi untuk invoice ini diterbitkan.' })}
      ${fld(f, { name: 'pay_method', label: 'Metode bayar', list: 'dl-pay', ph: 'Transfer Bank' })}
      ${fld(f, { name: 'admin_finance', label: 'Admin finance', ph: s.admin_finance || 'Nama admin', tip: 'Nama admin yang mengurus tagihan ini (tampil di invoice).' })}
    </div>
  </section>

  <section class="card">
    <div class="card-head"><span class="num-badge">2</span><h2>Data siswa &amp; penerima tagihan</h2>${tip('Ketik nama siswa lama: data kontaknya terisi otomatis dari arsip.')}</div>
    <div class="fgrid">
      ${fld(f, { name: 'student_name', label: 'Nama siswa', req: true, list: 'dl-students', ph: 'mis. Budi Santoso', max: 120 })}
      ${fld(f, { name: 'student_id', label: 'ID siswa', ph: sug.student_id ? `Otomatis: ${sug.student_id}` : 'Otomatis', max: 40, tip: 'Nomor unik siswa. Kosongkan untuk siswa baru, sistem buatkan otomatis.' })}
      ${fld(f, { name: 'bill_to', label: 'Kepada (yang membayar)', ph: 'mis. Ibu Rina (orang tua)', max: 120, tip: 'Nama yang ditagih, biasanya orang tua/wali. Kalau siswa bayar sendiri, isi nama siswa.' })}
      ${fld(f, { name: 'grade', label: 'Jenjang/kelas', ph: 'mis. SMA Kelas 12', max: 60 })}
      ${fld(f, { name: 'program', label: 'Program', list: 'dl-programs', ph: 'mis. Les Privat Matematika – Online', max: 160 })}
      ${fld(f, { name: 'curriculum', label: 'Kurikulum', ph: 'mis. Merdeka / Cambridge', max: 80 })}
      ${fld(f, { name: 'package', label: 'Paket', ph: 'mis. 16 sesi', max: 80 })}
      ${fld(f, { name: 'period', label: 'Periode', ph: 'mis. 04 Desember 2026 – 31 Januari 2027', max: 120, tip: 'Rentang waktu layanan. Bisa ketik bebas atau pilih tanggal di bawah.',
        after: html`<div class="fgrid tight"><input type="date" id="per-a" aria-label="Periode mulai"><input type="date" id="per-b" aria-label="Periode selesai"></div>` })}
      ${fld(f, { name: 'whatsapp', label: 'No. WhatsApp', ph: '08xxxxxxxxxx', inputmode: 'tel', max: 60 })}
      ${fld(f, { name: 'email', label: 'Email', type: 'email', ph: 'nama@email.com', max: 120 })}
      ${fld(f, { name: 'address', label: 'Alamat', type: 'textarea', max: 300, ph: 'Alamat penagihan' })}
      ${fld(f, { name: 'npwp', label: 'NPWP/NIK', ph: 'Opsional', max: 60, tip: 'Hanya perlu kalau yang bayar minta faktur pajak / instansi. Boleh dikosongkan.' })}
    </div>
  </section>

  <section class="card">
    <div class="card-head"><span class="num-badge">3</span><h2>Rincian tagihan</h2>${tip('Subtotal per baris = Qty × Harga satuan − Diskon baris.')}<span class="grow"></span><button class="btn sm" type="button" id="add-item">＋ Tambah baris</button></div>
    <div class="items-head"><span>Deskripsi layanan</span><span>Qty</span><span>Satuan</span><span>Harga satuan</span><span>Diskon</span><span class="ta-r">Subtotal</span><span></span></div>
    <div id="items">${itemsRows(f)}</div>
    <div class="fgrid mt14">
      <div class="field">
        <label for="f-extra_discount">Diskon tambahan ${tip('Potongan dari total (mis. promo/diskon loyal). Klik tombol persen untuk menghitung otomatis.')}</label>
        <div class="input-group"><span class="prefix">Rp</span><input id="f-extra_discount" class="money" data-f="extra_discount" data-money inputmode="numeric" value="${f.extra_discount ? fmtNum(f.extra_discount) : ''}" placeholder="0"></div>
        <div class="chips flat">${[5, 10, 15, 20].map((p) => html`<button type="button" class="chip" data-pct="${p}">${p}%</button>`)}<button type="button" class="chip" data-pct="0">Hapus</button></div>
      </div>
      <div class="field">
        <span class="lbl">Pajak ${tip('PPh 23 (2%) dipotong oleh pembayar berbentuk badan usaha/instansi. Untuk orang tua/perorangan biarkan MATI.')}</span>
        <label class="switch"><input type="checkbox" data-f="pph23" ${f.pph23 ? raw('checked') : ''}><span class="track"></span>Potong PPh 23 (2%)</label>
      </div>
      ${fld(f, { name: 'notes', label: 'Catatan tambahan', type: 'textarea', span: true, max: 1000, ph: 'Opsional. Muncul di bawah catatan standar invoice.' })}
    </div>
  </section>

  <section class="card">
    <div class="card-head"><span class="num-badge">4</span><h2>Ringkasan</h2></div>
    <div class="summary" id="summary"></div>
  </section>`;
}

function itemsRows(f) {
  return f.items.map((it, i) => html`<div class="item-row" data-i="${i}">
    <div class="desc"><span class="lbl-m">Deskripsi</span><textarea data-item="desc" maxlength="300" rows="1" placeholder="mis. Pembayaran Paket Les Privat Matematika (Online)" aria-label="Deskripsi baris ${i + 1}">${it.desc}</textarea></div>
    <div><span class="lbl-m">Qty</span><input data-item="qty" inputmode="decimal" value="${it.qty}" aria-label="Qty baris ${i + 1}"></div>
    <div><span class="lbl-m">Satuan</span><input data-item="unit" maxlength="20" value="${it.unit}" placeholder="sesi" aria-label="Satuan baris ${i + 1}"></div>
    <div><span class="lbl-m">Harga satuan</span><input class="money" data-item="price" data-money inputmode="numeric" value="${it.price ? fmtNum(it.price) : ''}" placeholder="0" aria-label="Harga baris ${i + 1}"></div>
    <div><span class="lbl-m">Diskon</span><input class="money" data-item="discount" data-money inputmode="numeric" value="${it.discount ? fmtNum(it.discount) : ''}" placeholder="0" aria-label="Diskon baris ${i + 1}"></div>
    <div class="sub" data-sub>${rupiah(calcInvoice({ items: [it] }).subtotal)}</div>
    <div><button type="button" class="btn sm icon ghost danger" data-del="${i}" aria-label="Hapus baris ${i + 1}" data-tip="Hapus baris ini" ${f.items.length < 2 ? raw('disabled') : ''}>✕</button></div>
  </div>`);
}

function kwitansiForm(f, sug, openInvs) {
  const linked = f.invoice_id ? openInvs.find((i) => i.id === f.invoice_id) : null;
  return html`
  <section class="card">
    <div class="card-head"><span class="num-badge">1</span><h2>Ambil dari invoice</h2>${tip('Pilih invoice yang dibayar: semua data terisi otomatis dan status invoice ikut berubah jadi Lunas.')}</div>
    <div class="fgrid">
      <div class="field span2">
        <label for="pick-invoice">Invoice yang dibayar</label>
        <select id="pick-invoice">
          <option value="">— Tanpa invoice / isi manual —</option>
          ${openInvs.map((i) => html`<option value="${i.id}" ${f.invoice_id === i.id ? raw('selected') : ''}>${i.number} · ${i.student_name} · sisa ${rupiah(i.remaining)}</option>`)}
          ${f.invoice_id && !linked ? html`<option value="${f.invoice_id}" selected>${f.invoice_ref || 'Invoice #' + f.invoice_id}</option>` : ''}
        </select>
        <span class="hint">${openInvs.length ? `${openInvs.length} invoice belum lunas.` : 'Tidak ada invoice yang belum lunas.'}</span>
      </div>
    </div>
  </section>

  <section class="card">
    <div class="card-head"><span class="num-badge">2</span><h2>Info kwitansi</h2></div>
    <div class="fgrid">
      ${fld(f, { name: 'kw_number', label: 'No. Kwitansi', ph: sug.number ? `Otomatis: ${sug.number}` : 'Otomatis', tip: 'Kosongkan = dibuat otomatis, contoh KW/CREYAEDU/0014/12/2026.' })}
      ${fld(f, { name: 'kw_date', label: 'Tanggal bayar', type: 'date', req: true, tip: 'Tanggal uang diterima. Menentukan revenue masuk ke bulan apa.' })}
      ${fld(f, { name: 'pay_method', label: 'Metode bayar', list: 'dl-pay', ph: 'Transfer' })}
      ${fld(f, { name: 'created_by', label: 'Dibuat oleh', ph: app.me.settings.kw_created_by || 'Admin' })}
    </div>
  </section>

  <section class="card">
    <div class="card-head"><span class="num-badge">3</span><h2>Rincian pembayaran</h2></div>
    <div class="fgrid">
      <div class="field span2">
        <label for="f-amount">Jumlah diterima <span class="req">*</span>${tip('Nominal yang benar-benar masuk. Kalau kurang dari tagihan, invoice jadi "Dibayar sebagian".')}</label>
        <div class="input-group big"><span class="prefix">Rp</span><input id="f-amount" class="money" data-f="amount" data-money inputmode="numeric" value="${f.amount ? fmtNum(f.amount) : ''}" placeholder="0"></div>
      </div>
      ${fld(f, { name: 'received_from', label: 'Diterima dari', ph: 'mis. Ibu Rina', max: 120, tip: 'Nama orang yang membayar (juga tampil di kolom tanda tangan Pembayar).' })}
      ${fld(f, { name: 'student_name', label: 'Nama siswa', req: true, list: 'dl-students', max: 120 })}
      ${fld(f, { name: 'student_id', label: 'ID siswa', max: 40, ph: 'mis. CE-SIS-0013' })}
      ${fld(f, { name: 'program_package', label: 'Program / paket', list: 'dl-programs', max: 240, ph: 'mis. Les Privat Matematika – Online - Paket 8 Sesi' })}
      ${fld(f, { name: 'period', label: 'Periode layanan', max: 120, ph: 'mis. 04 Desember – 31 Januari 2027' })}
      ${fld(f, { name: 'payment_note', label: 'Keterangan', max: 200, ph: 'Pembayaran Paket Belajar' })}
    </div>
  </section>

  <section class="card">
    <div class="card-head"><span class="num-badge">4</span><h2>Ringkasan</h2></div>
    <div class="summary" id="summary"></div>
  </section>`;
}

async function viewBuat(view, params) {
  if (!app.compose) app.compose = loadDraft() || newCompose();
  const c = app.compose;
  const want = params.get('type');
  const editId = Number(params.get('edit')) || 0;
  const fromId = Number(params.get('from')) || 0;

  if (editId && (!c.edit || c.edit.id !== editId)) {
    const d = await api('GET', `/api/documents/${editId}`);
    if (d.voided_at) { toast('Dokumen yang dibatalkan tidak bisa diedit.', 'err'); location.hash = '#/riwayat'; return; }
    c.mode = d.type;
    c[d.type] = { ...(d.type === 'invoice' ? blankInvoice() : blankKwitansi()), ...d.fields };
    if (d.type === 'invoice' && !c.invoice.items.length) c.invoice.items = [blankItem()];
    c.edit = { id: d.id, type: d.type, number: d.number };
    history.replaceState(null, '', '#/buat');
  } else if (fromId) {
    const inv = await api('GET', `/api/documents/${fromId}`);
    c.mode = 'kwitansi';
    c.edit = null;
    c.kwitansi = applyInvoiceToKw(blankKwitansi(), inv);
    history.replaceState(null, '', '#/buat');
  } else if (want === 'invoice' || want === 'kwitansi') {
    if (c.edit) { c.edit = null; c.invoice = blankInvoice(); c.kwitansi = blankKwitansi(); }
    c.mode = want;
    history.replaceState(null, '', '#/buat');
  }

  const [openInvs, students] = await Promise.all([api('GET', '/api/invoices/open'), api('GET', '/api/students')]);
  app.students = students;
  c.openInvs = openInvs;
  await refreshSuggest();

  const programs = [...new Set(students.map((s) => s.program).filter(Boolean))];
  mount(view, html`
    <div class="page-head">
      <div><h1>Buat dokumen</h1><p>Isi manual atau cukup ngobrol dengan Asisten AI di samping. Form terisi otomatis.</p></div>
    </div>
    ${c.edit ? html`<div class="banner edit-banner"><span class="b-ic">✏️</span><div class="b-main"><b>Mode edit: ${c.edit.number}</b><small>Perubahan akan memperbarui dokumen ini (nomor tetap).</small></div><button class="btn sm" id="cancel-edit" type="button">Batal edit</button></div>` : ''}
    <div class="chooser">
      <span class="q">Mau bikin apa? ${tip('Invoice = tagihan sebelum bayar. Kwitansi = bukti setelah uang diterima.')}</span>
      <div class="seg" role="tablist" aria-label="Jenis dokumen">
        <button type="button" role="tab" data-mode="invoice" aria-selected="${c.mode === 'invoice'}" ${c.edit && c.edit.type !== 'invoice' ? raw('disabled') : ''}>🧾 Invoice</button>
        <button type="button" role="tab" data-mode="kwitansi" aria-selected="${c.mode === 'kwitansi'}" ${c.edit && c.edit.type !== 'kwitansi' ? raw('disabled') : ''}>✅ Kwitansi</button>
      </div>
    </div>
    <div class="compose">
      <div>
        <form id="doc-form" novalidate autocomplete="off"></form>
        <div class="action-bar glass">
          <div class="ab-total"><small id="ab-label">Total tagihan</small><b id="ab-total">Rp 0</b></div>
          ${!c.edit && app.me.notify ? html`<label class="switch ab-send" data-tip="Setelah terbit, dokumen langsung dikirim ke WhatsApp & email peserta (lewat n8n)"><input type="checkbox" id="ab-send" ${c.send !== false ? raw('checked') : ''}><span class="track"></span>📤 Kirim</label>` : ''}
          <button class="btn ghost" type="button" id="btn-reset" data-tip="Kosongkan form ini">↺ Reset</button>
          <button class="btn" type="button" id="btn-preview" data-tip="Lihat hasil cetak sebelum disimpan">👀 Pratinjau</button>
          <button class="btn primary" type="button" id="btn-save">${c.edit ? '💾 Simpan perubahan' : '🚀 Simpan & Terbitkan'}</button>
        </div>
      </div>
      ${aiPanel()}
    </div>
    <datalist id="dl-students">${students.map((s) => html`<option value="${s.name}">${s.student_id}</option>`)}</datalist>
    <datalist id="dl-programs">${programs.map((p) => html`<option value="${p}"></option>`)}</datalist>
    <datalist id="dl-pay">${PAY_METHODS.map((p) => html`<option value="${p}"></option>`)}</datalist>
  `);

  const fab = document.createElement('button');
  fab.className = 'ai-fab'; fab.type = 'button'; fab.innerHTML = '✨ Tanya AI';
  fab.addEventListener('click', () => { $('.ai-panel').classList.add('open'); $('#ai-text')?.focus(); });
  document.body.appendChild(fab);

  renderForm();
  bindAi();

  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => switchMode(b.dataset.mode)));
  $('#cancel-edit')?.addEventListener('click', () => { c.edit = null; c.invoice = blankInvoice(); c.kwitansi = blankKwitansi(); saveDraft(); route(); });
  $('#btn-reset').addEventListener('click', async () => {
    const ok = await confirmModal({ title: 'Kosongkan form?', message: `Semua isian ${c.mode === 'invoice' ? 'invoice' : 'kwitansi'} yang belum disimpan akan dihapus.`, okText: 'Ya, kosongkan' });
    if (!ok) return;
    c[c.mode] = c.mode === 'invoice' ? blankInvoice() : blankKwitansi();
    if (c.edit) c.edit = null;
    saveDraft(); route();
  });
  $('#btn-preview').addEventListener('click', preview);
  $('#btn-save').addEventListener('click', save);
  $('#ab-send')?.addEventListener('change', (e) => { app.compose.send = e.target.checked; });
}

function applyInvoiceToKw(kw, inv) {
  const fi = inv.fields;
  const paid = inv.paid || 0;
  return {
    ...kw,
    invoice_id: inv.id, invoice_ref: inv.number,
    student_name: fi.student_name || '', student_id: fi.student_id || '',
    received_from: fi.bill_to || fi.student_name || '', period: fi.period || '',
    program_package: [fi.program, fi.package ? 'Paket ' + fi.package : ''].filter(Boolean).join(' - '),
    amount: Math.max(0, inv.amount - paid) || inv.amount,
    pay_method: kw.pay_method || 'Transfer',
  };
}

async function refreshSuggest() {
  const c = app.compose;
  const date = c.mode === 'invoice' ? c.invoice.inv_date : c.kwitansi.kw_date;
  try { c.suggest = await api('GET', `/api/suggest?type=${c.mode}&date=${encodeURIComponent(date || '')}`); } catch { c.suggest = {}; }
}

function switchMode(mode) {
  const c = app.compose;
  if (c.mode === mode || (c.edit && c.edit.type !== mode)) return;
  c.mode = mode;
  $$('[data-mode]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
  saveDraft();
  refreshSuggest().then(renderForm);
  renderForm();
}

function renderForm() {
  const c = app.compose;
  const form = $('#doc-form');
  if (!form) return;
  const f = c[c.mode];
  mount(form, c.mode === 'invoice' ? invoiceForm(f, c.suggest) : kwitansiForm(f, c.suggest, c.openInvs || []));
  $('#btn-save').innerHTML = c.edit ? '💾 Simpan perubahan' : (c.mode === 'invoice' ? '🚀 Terbitkan Invoice' : '🚀 Terbitkan Kwitansi');
  $('#ab-label').textContent = c.mode === 'invoice' ? 'Total tagihan' : 'Jumlah diterima';
  bindForm(form);
  updateSummary();
}

function bindForm(form) {
  const c = app.compose;
  const state = () => c[c.mode];

  form.addEventListener('input', (e) => {
    const t = e.target;
    const f = state();
    if (t.dataset.money !== undefined) {
      const n = parseMoney(t.value);
      t.value = n ? fmtNum(n) : '';
    }
    if (t.dataset.f) {
      const k = t.dataset.f;
      f[k] = t.type === 'checkbox' ? t.checked : t.dataset.money !== undefined ? parseMoney(t.value) : t.value;
    } else if (t.dataset.item) {
      const row = t.closest('.item-row');
      const it = f.items[+row.dataset.i];
      const k = t.dataset.item;
      it[k] = t.dataset.money !== undefined ? parseMoney(t.value) : k === 'qty' ? Number(String(t.value).replace(',', '.')) || 0 : t.value;
      $('[data-sub]', row).textContent = rupiah(calcInvoice({ items: [it] }).subtotal);
    }
    updateSummary();
    saveDraft();
  });

  form.addEventListener('change', async (e) => {
    const t = e.target;
    const f = state();
    if (t.dataset.f === 'student_name') autofillStudent(f, t.value);
    if (t.dataset.f === 'inv_date' || t.dataset.f === 'kw_date') { await refreshSuggest(); const nf = $('#f-' + (c.mode === 'invoice' ? 'inv_number' : 'kw_number')); if (nf && c.suggest.number) nf.placeholder = `Otomatis: ${c.suggest.number}`; }
    if (t.id === 'per-a' || t.id === 'per-b') {
      const a = $('#per-a').value; const b = $('#per-b').value;
      if (a && b) {
        f.period = `${longDate(a)} – ${longDate(b)}`;
        $('#f-period').value = f.period;
        flash($('#f-period'));
      }
    }
    if (t.id === 'pick-invoice') {
      const id = Number(t.value);
      if (!id) { Object.assign(f, { invoice_id: null, invoice_ref: '' }); saveDraft(); return; }
      const inv = (c.openInvs || []).find((i) => i.id === id);
      if (inv) {
        c.kwitansi = applyInvoiceToKw(f, inv);
        saveDraft();
        renderForm();
        $$('#doc-form [data-f]').forEach((el) => { if (el.value) flash(el); });
        toast(`Data diambil dari ${inv.number}`);
      }
    }
    saveDraft();
  });

  form.addEventListener('click', (e) => {
    const f = state();
    const del = e.target.closest('[data-del]');
    if (del) { f.items.splice(+del.dataset.del, 1); rerenderItems(); return; }
    const pct = e.target.closest('[data-pct]');
    if (pct) {
      const p = Number(pct.dataset.pct);
      const sub = calcInvoice({ ...f, extra_discount: 0 }).subtotal;
      f.extra_discount = Math.round((sub * p) / 100);
      const el = $('#f-extra_discount'); el.value = f.extra_discount ? fmtNum(f.extra_discount) : ''; flash(el);
      updateSummary(); saveDraft(); return;
    }
    const due = e.target.closest('[data-due]');
    if (due) {
      f.due_date = addDays(f.inv_date || today(), Number(due.dataset.due));
      const el = $('#f-due_date'); el.value = f.due_date; flash(el); saveDraft();
    }
  });
  $('#add-item', form)?.addEventListener('click', () => { state().items.push(blankItem()); rerenderItems(); $$('#items textarea').pop()?.focus(); });
}

function rerenderItems() {
  const f = app.compose.invoice;
  mount($('#items'), html`${itemsRows(f)}`);
  updateSummary(); saveDraft();
}

function autofillStudent(f, name) {
  const st = app.students.find((s) => s.name.toLowerCase() === String(name).trim().toLowerCase());
  if (!st) return;
  const filled = [];
  const set = (k, v) => { if (v && !f[k]) { f[k] = v; filled.push(k); } };
  set('student_id', st.student_id);
  if (app.compose.mode === 'invoice') {
    ['bill_to', 'grade', 'program', 'curriculum', 'package', 'whatsapp', 'email', 'address', 'npwp'].forEach((k) => set(k, st[k]));
  } else {
    set('received_from', st.bill_to);
  }
  if (filled.length) {
    filled.forEach((k) => { const el = $('#f-' + k); if (el) { el.value = f[k]; flash(el); } });
    toast(`Data ${st.name} diambil dari arsip (${filled.length} kolom).`, 'info');
    saveDraft();
  }
}

function flash(el) { el.classList.remove('ai-filled'); void el.offsetWidth; el.classList.add('ai-filled'); }

function updateSummary() {
  const c = app.compose;
  const f = c[c.mode];
  const box = $('#summary');
  if (!box) return;
  if (c.mode === 'invoice') {
    const k = calcInvoice(f);
    mount(box, html`
      <div class="row"><span>Subtotal</span><b>${rupiah(k.subtotal)}</b></div>
      <div class="row"><span>Diskon tambahan</span><b>− ${rupiah(k.extra)}</b></div>
      <div class="row"><span>DPP (dasar pajak) ${tip('DPP = Subtotal − Diskon tambahan. Ini dasar perhitungan PPh 23.')}</span><b>${rupiah(k.dpp)}</b></div>
      <div class="row"><span>PPh 23 (2%)</span><b>− ${rupiah(k.pph)}</b></div>
      <div class="row total"><span>TOTAL TAGIHAN</span><b class="grad-text">${rupiah(k.total)}</b></div>
      <div class="terbilang-box">Terbilang: ${terbilang(k.total)}</div>`);
    $('#ab-total').textContent = rupiah(k.total);
  } else {
    const inv = f.invoice_id ? (c.openInvs || []).find((i) => i.id === f.invoice_id) : null;
    mount(box, html`
      <div class="big-amount"><div class="muted">Telah diterima pembayaran sebesar</div><div class="v grad-text">${rupiah(f.amount)}</div></div>
      <div class="terbilang-box">Terbilang: ${terbilang(f.amount)}</div>
      ${inv ? html`<div class="row mt8"><span>Sisa tagihan ${inv.number}</span><b>${rupiah(inv.remaining)}</b></div>
        <div class="row"><span>Status invoice setelah ini</span><b>${f.amount >= inv.remaining ? html`<span class="badge paid">Lunas</span>` : html`<span class="badge partial">Dibayar sebagian</span>`}</b></div>` : ''}`);
    $('#ab-total').textContent = rupiah(f.amount);
  }
}

function payload() {
  const c = app.compose;
  const f = { ...c[c.mode] };
  if (c.mode === 'invoice') f.items = f.items.filter((it) => it.desc || it.price);
  return f;
}

async function preview() {
  const c = app.compose;
  const btn = $('#btn-preview');
  btn.disabled = true;
  try {
    const r = await api('POST', '/api/preview', { type: c.mode, fields: payload(), id: c.edit ? c.edit.id : undefined });
    const m = openModal({
      title: `Pratinjau ${c.mode === 'invoice' ? 'Invoice' : 'Kwitansi'} · ${r.number}`, size: 'wide',
      body: html`<iframe class="preview-frame" sandbox="allow-same-origin" title="Pratinjau dokumen"></iframe>`,
      foot: html`<span class="muted grow">Ini hanya pratinjau, belum tersimpan.</span><button class="btn ghost" data-close type="button">Ubah lagi</button><button class="btn primary" id="pv-save" type="button">🚀 Oke, simpan</button>`,
    });
    $('iframe', m.el).srcdoc = r.html;
    $('#pv-save', m.el).addEventListener('click', () => { m.close(); save(); });
  } catch (e) { toast(e.message, 'err'); } finally { btn.disabled = false; }
}

async function save() {
  const c = app.compose;
  const btn = $('#btn-save');
  const label = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span> Menyimpan…';
  try {
    const d = c.edit
      ? await api('PUT', `/api/documents/${c.edit.id}`, { fields: payload() })
      : await api('POST', '/api/documents', { type: c.mode, fields: payload(), send: Boolean(app.me.notify && c.send !== false) });
    const wasEdit = !!c.edit;
    c[c.mode] = c.mode === 'invoice' ? blankInvoice() : blankKwitansi();
    c.edit = null;
    saveDraft();
    const inv = d.type === 'invoice';
    const m = openModal({
      title: wasEdit ? 'Perubahan tersimpan' : 'Dokumen terbit!', size: 'sm',
      body: html`<div class="success-hero"><div class="s-ic">${inv ? '🧾' : '✅'}</div><h3>${inv ? 'Invoice' : 'Kwitansi'} ${wasEdit ? 'diperbarui' : 'berhasil dibuat'}</h3>
        <div class="doc-no">${d.number}</div><p class="muted">${d.student_name} · ${rupiah(d.amount)}</p>
        ${d.queued ? html`<p class="muted">📤 Sedang dikirim ke WhatsApp &amp; email peserta.</p>` : !wasEdit && app.me.notify && c.send !== false ? html`<p class="muted">Belum dikirim: dokumen ini belum punya nomor WA/email.</p>` : ''}</div>`,
      foot: html`${inv && !wasEdit ? html`<a class="btn" href="#/buat?from=${d.id}" data-close>✅ Buat kwitansinya</a>` : ''}
        <button class="btn ghost" data-close type="button">Bikin lagi</button>
        <a class="btn primary" href="/print/${d.id}?print=1" target="_blank" rel="noopener">📄 Unduh PDF</a>`,
    });
    m.el.addEventListener('click', (e) => { if (e.target.closest('a[href^="#/"]')) m.close(); });
    route();
  } catch (e) {
    toast(e.message, 'err');
  } finally {
    btn.disabled = false;
    btn.innerHTML = label;
  }
}

// ---- Panel AI ----
const AI_EXAMPLES = {
  invoice: [
    'Invoice buat Budi Santoso, ortunya Ibu Rina, les privat matematika online 8 sesi @150rb, jatuh tempo minggu depan',
    'Tambahin diskon 10% dan biaya pendaftaran 100rb',
    'Periode 1 Januari sampai 28 Februari 2027, kelas 12 SMA',
  ],
  kwitansi: [
    'Kwitansi lunas buat invoice terakhir Budi, transfer hari ini',
    'Terima cicilan 1jt dari Ibu Rina untuk Budi, via QRIS',
  ],
};
function aiPanel() {
  const c = app.compose;
  if (!app.me.ai) {
    return html`<aside class="ai-panel" aria-label="Asisten AI"><div class="ai-head"><div class="ai-orb"><span>✨</span></div><div class="grow"><b>Asisten AI</b><small>Belum tersambung</small></div><button class="btn sm ghost ai-close" type="button" data-ai-close>✕</button></div>
      <div class="ai-off">AI belum aktif. Admin server perlu mengisi <span class="kbd">N8N_WEBHOOK_URL</span> dan <span class="kbd">N8N_SECRET</span> di file <span class="kbd">.env</span>. Form tetap bisa diisi manual.</div></aside>`;
  }
  return html`<aside class="ai-panel" aria-label="Asisten AI">
    <div class="ai-head"><div class="ai-orb"><span>✨</span></div><div class="grow"><b>Asisten AI</b><small>Ketik santai, form terisi sendiri</small></div>
      ${tip('AI hanya MENGISI form. Kamu tetap cek dulu sebelum menekan Terbitkan. Data kontak tidak dikarang AI.')}
      <button class="btn sm ghost" type="button" id="ai-clear" data-tip="Mulai obrolan baru">🧹</button>
      <button class="btn sm ghost ai-close" type="button" data-ai-close aria-label="Tutup">✕</button></div>
    <div class="ai-msgs" id="ai-msgs" aria-live="polite"></div>
    <div class="chips" id="ai-chips"></div>
    <form class="ai-input" id="ai-form"><label class="sr-only" for="ai-text">Pesan untuk AI</label>
      <textarea id="ai-text" maxlength="4000" placeholder="mis. invoice buat Sinta, les inggris 12 sesi 175rb…" rows="1"></textarea>
      <button class="btn primary" type="submit" aria-label="Kirim" data-tip="Kirim (Enter)">➤</button></form>
  </aside>`;
}

function renderChat() {
  const c = app.compose;
  const box = $('#ai-msgs');
  if (!box) return;
  const intro = { role: 'assistant', content: `Halo! Aku bantu isi ${c.mode === 'invoice' ? 'invoice' : 'kwitansi'} kamu. Ceritain aja: nama siswa, program, jumlah sesi, harga, kapan jatuh tempo. Nanti form di kiri keisi otomatis ✨` };
  const msgs = [intro, ...c.chat];
  mount(box, html`${msgs.map((m) => html`<div class="msg ${m.role === 'user' ? 'user' : 'bot'} ${m.err ? 'err' : ''}">${m.content}${m.filled && m.filled.length ? html`<span class="filled">✓ Mengisi: ${m.filled.join(', ')}</span>` : ''}</div>`)}${c.aiBusy ? html`<div class="msg bot typing" aria-label="AI sedang mengetik"><i></i><i></i><i></i></div>` : ''}`);
  box.scrollTop = box.scrollHeight;
  const chips = $('#ai-chips');
  if (chips) mount(chips, c.chat.length ? raw('') : html`${AI_EXAMPLES[c.mode].map((t) => html`<button type="button" class="chip" data-ex="${t}">${t}</button>`)}`);
}

function bindAi() {
  $$('[data-ai-close]').forEach((b) => b.addEventListener('click', () => $('.ai-panel').classList.remove('open')));
  if (!app.me.ai) return;
  const c = app.compose;
  const ta = $('#ai-text');
  renderChat();
  const autosize = () => { ta.style.height = '44px'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; };
  ta.addEventListener('input', autosize);
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#ai-form').requestSubmit(); } });
  $('#ai-form').addEventListener('submit', (e) => { e.preventDefault(); const t = ta.value.trim(); if (t) { ta.value = ''; autosize(); askAi(t); } });
  $('#ai-chips').addEventListener('click', (e) => { const b = e.target.closest('[data-ex]'); if (b) { ta.value = b.dataset.ex; autosize(); ta.focus(); } });
  $('#ai-clear').addEventListener('click', () => { c.chat = []; saveDraft(); renderChat(); });
}

async function askAi(text) {
  const c = app.compose;
  if (c.aiBusy) return;
  c.chat.push({ role: 'user', content: text });
  c.aiBusy = true;
  renderChat();
  try {
    const history = c.chat.slice(-9, -1).map((m) => ({ role: m.role, content: m.content }));
    const r = await api('POST', '/api/ai/fill', { message: text, mode: c.mode, current: payload(), history });
    if (r.mode !== c.mode && !(c.edit && c.edit.type !== r.mode)) {
      c.mode = r.mode;
      $$('[data-mode]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === r.mode)));
      toast(`Pindah ke tab ${r.mode === 'invoice' ? 'Invoice' : 'Kwitansi'}`, 'info');
      await refreshSuggest();
    }
    const f = c[c.mode];
    const changed = [];
    for (const [k, v] of Object.entries(r.fields || {})) {
      if (!(k in LABELS)) continue;
      if (k === 'items') { if (Array.isArray(v) && v.length) { f.items = v.map((it) => ({ ...blankItem(), ...it })); changed.push(k); } continue; }
      if (JSON.stringify(f[k]) !== JSON.stringify(v)) { f[k] = v; changed.push(k); }
    }
    c.aiBusy = false;
    c.chat.push({ role: 'assistant', content: r.reply, filled: changed.filter((k) => k !== 'invoice_id').map((k) => LABELS[k]) });
    saveDraft();
    renderForm();
    renderChat();
    for (const k of changed) {
      if (k === 'items') $$('#items input, #items textarea').forEach(flash);
      else if (k === 'pph23') { const el = $('[data-f="pph23"]'); if (el) flash(el.nextElementSibling); }
      else { const el = $('#f-' + k); if (el) flash(el); }
      if (k === 'invoice_id') { const el = $('#pick-invoice'); if (el) flash(el); }
    }
    if (changed.length && innerWidth <= 1000) setTimeout(() => $('.ai-panel')?.classList.remove('open'), 1400);
  } catch (e) {
    c.aiBusy = false;
    c.chat.push({ role: 'assistant', content: e.message, err: true });
    renderChat();
  }
}

// ================= RIWAYAT =================
async function viewRiwayat(view) {
  const flt = app.riwayat || (app.riwayat = { q: '', type: '', month: '', status: '' });
  mount(view, html`
    <div class="page-head">
      <div><h1>Riwayat &amp; Export</h1><p>Semua invoice dan kwitansi yang pernah dibuat. Otomatis tersimpan ke database.</p></div>
      <div class="actions"><button class="btn primary" id="btn-export" type="button">📥 Export rekap</button></div>
    </div>
    <div class="filters">
      <div class="search"><label class="sr-only" for="flt-q">Cari</label><input id="flt-q" placeholder="Cari nomor, nama siswa, atau pembayar…" value="${flt.q}"></div>
      <div class="seg small" role="tablist" aria-label="Jenis">
        ${[['', 'Semua'], ['invoice', '🧾 Invoice'], ['kwitansi', '✅ Kwitansi']].map(([v, l]) => html`<button type="button" data-t="${v}" aria-selected="${flt.type === v}">${l}</button>`)}
      </div>
      <label class="sr-only" for="flt-month">Bulan</label><input type="month" id="flt-month" value="${flt.month}" data-tip="Filter per bulan (kosongkan = semua)">
      <label class="sr-only" for="flt-status">Status</label>
      <select id="flt-status">
        ${[['', 'Semua status'], ['UNPAID', 'Belum dibayar'], ['PARTIAL', 'Dibayar sebagian'], ['PAID', 'Lunas (invoice)'], ['LUNAS', 'Kwitansi lunas'], ['VOID', 'Dibatalkan']].map(([v, l]) => html`<option value="${v}" ${flt.status === v ? raw('selected') : ''}>${l}</option>`)}
      </select>
    </div>
    <section class="card pad6">
      <div class="table-wrap"><table class="docs"><thead><tr><th>Nomor</th><th>Tanggal</th><th>Siswa</th><th>Pembayar</th><th class="ta-r">Jumlah</th><th>Status</th><th class="ta-r">Aksi</th></tr></thead><tbody id="doc-rows"></tbody></table></div>
      <div id="doc-more" class="more-row"></div>
    </section>`);

  let offset = 0;
  const load = async (append = false) => {
    if (!append) offset = 0;
    const qs = new URLSearchParams({ q: flt.q, type: flt.type, month: flt.month, status: flt.status, limit: 50, offset });
    const r = await api('GET', '/api/documents?' + qs);
    const rows = r.items.map(docRow);
    const tb = $('#doc-rows');
    if (!append) mount(tb, html`${rows}`); else tb.insertAdjacentHTML('beforeend', html`${rows}`[RAW]);
    if (!r.total) mount(tb, html`<tr><td colspan="7"><div class="empty"><div class="e-ic">🔎</div>Belum ada dokumen yang cocok.</div></td></tr>`);
    offset += r.items.length;
    mount($('#doc-more'), offset < r.total ? html`<button class="btn" id="more" type="button">Muat lebih banyak (${r.total - offset} lagi)</button>` : html`<span class="muted">${r.total} dokumen</span>`);
    $('#more')?.addEventListener('click', () => load(true));
  };
  let deb;
  $('#flt-q').addEventListener('input', (e) => { clearTimeout(deb); deb = setTimeout(() => { flt.q = e.target.value.trim(); load(); }, 250); });
  $$('[data-t]').forEach((b) => b.addEventListener('click', () => { flt.type = b.dataset.t; $$('[data-t]').forEach((x) => x.setAttribute('aria-selected', String(x === b))); load(); }));
  $('#flt-month').addEventListener('change', (e) => { flt.month = e.target.value; load(); });
  $('#flt-status').addEventListener('change', (e) => { flt.status = e.target.value; load(); });
  $('#btn-export').addEventListener('click', () => openExport(flt.month));
  $('#doc-rows').addEventListener('click', async (e) => {
    const pay = e.target.closest('[data-pay]');
    if (pay) { openPayModal(Number(pay.dataset.pay)); return; }
    const snd = e.target.closest('[data-send]');
    if (snd) { openSendModal(Number(snd.dataset.send)); return; }
    const b = e.target.closest('[data-void]');
    if (!b) return;
    const reason = await confirmModal({ title: 'Batalkan dokumen?', message: `Dokumen ${b.dataset.num} akan ditandai DIBATALKAN dan tidak dihitung di rekap. Data tetap tersimpan untuk jejak audit.`, okText: 'Batalkan dokumen', danger: true, input: 'Alasan (opsional)' });
    if (reason === null) return;
    try { await api('POST', `/api/documents/${b.dataset.void}/void`, { reason }); toast('Dokumen dibatalkan.'); load(); } catch (err) { toast(err.message, 'err'); }
  });
  await load();
}

function docRow(d) {
  const inv = d.type === 'invoice';
  const st = d.voided_at ? 'VOID' : d.status;
  const overdue = inv && !d.voided_at && d.status !== 'PAID' && d.fields.due_date && d.fields.due_date < app.me.today;
  return html`<tr class="${d.voided_at ? 'void' : ''}">
    <td data-l="${inv ? 'Invoice' : 'Kwitansi'}"><span title="${inv ? 'Invoice' : 'Kwitansi'}">${inv ? '🧾' : '✅'}</span> <span class="num">${d.number}</span></td>
    <td data-l="Tanggal">${dmy(d.doc_date)}</td>
    <td data-l="Siswa"><b>${d.student_name}</b><br><small class="muted">${d.student_id}</small></td>
    <td data-l="Pembayar">${d.party}</td>
    <td class="amt" data-l="Jumlah">${rupiah(d.amount)}</td>
    <td data-l="Status"><span class="badge ${st.toLowerCase()}">${STATUS[st] || st}</span>${overdue ? html` <span class="badge overdue" data-tip="Jatuh tempo ${dmy(d.fields.due_date)}">Lewat tempo</span>` : ''}</td>
    <td><div class="acts">
      <a class="btn sm" href="/print/${d.id}" target="_blank" rel="noopener" data-tip="Lihat & unduh PDF">📄 PDF</a>
      ${!d.voided_at ? html`<a class="btn sm ghost" href="#/buat?edit=${d.id}" data-tip="Ubah isi dokumen">✏️</a>` : ''}
      ${inv && !d.voided_at && d.status !== 'PAID' ? html`<button class="btn sm ghost" type="button" data-pay="${d.id}" data-tip="Sudah transfer? Terbitkan kwitansi dalam 1 klik">✅ Lunas</button>` : ''}
      ${!d.voided_at ? html`<button class="btn sm ghost" type="button" data-send="${d.id}" data-tip="Kirim ke WA/email atau salin link">📤</button>` : ''}
      ${!d.voided_at ? html`<button class="btn sm ghost danger" type="button" data-void="${d.id}" data-num="${d.number}" data-tip="Batalkan (tidak dihapus)">🚫</button>` : ''}
    </div></td>
  </tr>`;
}

function openExport(month) {
  const ym = month || app.me.today.slice(0, 7);
  const m = openModal({
    title: 'Export rekap', size: 'sm',
    body: html`
      <div class="field mb12"><span class="lbl">Periode ${tip('Bulanan untuk laporan rutin. Tahunan berisi ringkasan per bulan dalam satu file.')}</span>
        <div class="seg small" role="tablist"><button type="button" data-p="m" aria-selected="true">Bulanan</button><button type="button" data-p="y" aria-selected="false">Tahunan</button></div></div>
      <div class="field" id="ex-m"><label for="ex-month">Bulan</label><input type="month" id="ex-month" value="${ym}"></div>
      <div class="field" id="ex-y" hidden><label for="ex-year">Tahun</label><input type="number" id="ex-year" min="2020" max="2100" value="${ym.slice(0, 4)}"></div>
      <div class="field mt12"><label for="ex-format">Format</label>
        <select id="ex-format"><option value="xlsx">Excel lengkap (.xlsx) — disarankan</option><option value="csv-invoice">CSV daftar invoice</option><option value="csv-kwitansi">CSV daftar kwitansi</option></select>
        <span class="hint">Excel berisi 4 sheet: Ringkasan, Invoice, Kwitansi, Per Program — rapi, ada total &amp; filter.</span></div>`,
    foot: html`<button class="btn ghost" data-close type="button">Batal</button><button class="btn primary" id="ex-go" type="button">📥 Unduh</button>`,
  });
  let mode = 'm';
  $$('[data-p]', m.el).forEach((b) => b.addEventListener('click', () => {
    mode = b.dataset.p;
    $$('[data-p]', m.el).forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    $('#ex-m', m.el).hidden = mode !== 'm'; $('#ex-y', m.el).hidden = mode !== 'y';
  }));
  $('#ex-go', m.el).addEventListener('click', () => {
    const period = mode === 'm' ? $('#ex-month', m.el).value : String($('#ex-year', m.el).value);
    if (!/^\d{4}(-\d{2})?$/.test(period)) { toast('Pilih periode dulu.', 'err'); return; }
    const a = document.createElement('a');
    a.href = `/api/export?period=${encodeURIComponent(period)}&format=${encodeURIComponent($('#ex-format', m.el).value)}`;
    a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    toast('Export sedang diunduh…', 'info');
    m.close();
  });
}

// ================= Kirim, link & tandai lunas (dipakai di Riwayat & Pendaftar) =================
const NOTIF = { PENDING: ['⏳', 'Antre dikirim'], SENT: ['📤', 'Terkirim'], FAILED: ['⚠️', 'Gagal kirim'], SKIPPED: ['⏸️', 'Tidak terkirim (n8n belum disambung)'] };
function notifBadge(n) {
  if (!n) return html`<span class="muted">-</span>`;
  const [ic, label] = NOTIF[n.status] || ['•', n.status];
  const ch = n.status === 'SENT' ? [n.whatsapp === 'sent' ? 'WA ✓' : n.whatsapp === 'failed' ? 'WA ✗' : '', n.email === 'sent' ? 'Email ✓' : n.email === 'failed' ? 'Email ✗' : ''].filter(Boolean).join(' · ') : '';
  const tipText = n.status === 'FAILED' || n.status === 'SKIPPED' ? n.last_error : n.sent_at ? `Dikirim ${new Date(n.sent_at).toLocaleString('id-ID')}` : 'Menunggu antrean';
  return html`<span class="notif ${n.status.toLowerCase()}" data-tip="${tipText || label}">${ic} ${ch || label}</span>`;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Link disalin.'); } catch { toast('Gagal menyalin. Salin manual dari kolom link.', 'err'); }
}

async function openSendModal(docId) {
  const [d, info] = await Promise.all([api('GET', `/api/documents/${docId}`), api('GET', `/api/documents/${docId}/link`)]);
  const label = d.type === 'invoice' ? 'invoice' : 'kwitansi';
  const m = openModal({
    title: `Kirim ${label}`, size: 'sm',
    body: html`
      <p class="muted mt0">${d.number} · ${d.student_name} · ${rupiah(d.amount)}</p>
      <div class="field"><label for="pub-link">Link ${label} untuk peserta ${tip('Link rahasia: siapa pun yang punya link ini bisa melihat dokumen. Tidak perlu login.')}</label>
        <div class="input-group"><input id="pub-link" readonly value="${info.link}"><button class="btn sm" type="button" id="copy-link">📋 Salin</button></div>
        <span class="hint">Bisa ditempel manual ke chat WhatsApp kalau perlu.</span></div>
      <div class="send-status mt12"><span class="lbl">Pengiriman terakhir:</span> ${notifBadge(info.notif)}</div>
      ${!app.me.notify ? html`<p class="callout mt12">⚙️ Pengiriman otomatis belum aktif. Isi <b>N8N_EVENTS_URL</b> di server supaya tombol Kirim bisa mengirim WA &amp; email.</p>` : ''}
      ${!info.can_send ? html`<p class="callout mt12">Dokumen ini belum punya nomor WhatsApp atau email. Lengkapi lewat ✏️ Edit dulu.</p>` : ''}`,
    foot: html`<button class="btn ghost" type="button" id="rotate-link" data-tip="Link lama langsung tidak berlaku">🔄 Ganti link</button><span class="grow"></span>
      <button class="btn primary" type="button" id="do-send" ${info.can_send ? '' : raw('disabled')}>📤 Kirim ke WA &amp; email</button>`,
  });
  $('#copy-link', m.el).addEventListener('click', () => copyText($('#pub-link', m.el).value));
  $('#rotate-link', m.el).addEventListener('click', async () => {
    const ok = await confirmModal({ title: 'Ganti link?', message: 'Link lama langsung tidak bisa dibuka lagi. Pakai ini kalau link sempat terkirim ke orang yang salah.', okText: 'Ganti link', danger: true });
    if (!ok) return;
    try { const r = await api('POST', `/api/documents/${docId}/link/rotate`); $('#pub-link', m.el).value = r.link; toast('Link baru dibuat.'); } catch (e) { toast(e.message, 'err'); }
  });
  $('#do-send', m.el).addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      const r = await api('POST', `/api/documents/${docId}/send`);
      toast(r.notify ? 'Masuk antrean, sebentar lagi terkirim ke WA & email.' : 'Tercatat, tapi n8n belum disambung jadi belum terkirim.', r.notify ? 'ok' : 'info');
      m.close();
      if (app.route === 'riwayat' || app.route === 'pendaftar') route();
    } catch (err) { toast(err.message, 'err'); e.target.disabled = false; }
  });
}

async function openPayModal(invoiceId) {
  const inv = await api('GET', `/api/documents/${invoiceId}`);
  const remaining = Math.max(0, inv.amount - (inv.paid || 0));
  const st = { date: app.me.today, amount: remaining, pay_method: app.me.settings.default_pay_method || 'Transfer Bank' };
  const m = openModal({
    title: 'Tandai lunas', size: 'sm',
    body: html`
      <div class="pay-head"><div><b>${inv.number}</b><br><span class="muted">${inv.student_name}</span></div>
        <div class="ta-r"><span class="muted">Sisa tagihan</span><br><b class="big-num">${rupiah(remaining)}</b></div></div>
      <div class="fgrid tight mt12">
        <div class="field"><label for="pay-date">Tanggal bayar</label><input type="date" id="pay-date" value="${st.date}" max="${app.me.today}"></div>
        <div class="field"><label for="pay-method">Metode</label><input id="pay-method" list="dl-paym" value="${st.pay_method}" maxlength="60"></div>
        <div class="field span2"><label for="pay-amount">Jumlah diterima ${tip('Kalau peserta baru bayar sebagian (DP/cicilan), ubah jumlahnya. Invoice jadi "Dibayar sebagian".')}</label>
          <div class="input-group big"><span class="prefix">Rp</span><input id="pay-amount" class="money" inputmode="numeric" value="${fmtNum(remaining)}"></div>
          <div class="chips flat mt8"><button type="button" class="chip" data-amt="${remaining}">Lunas penuh</button><button type="button" class="chip" data-amt="${Math.round(remaining / 2 / 1000) * 1000}">50%</button></div></div>
      </div>
      <label class="switch mt14"><input type="checkbox" id="pay-send" ${app.me.notify ? raw('checked') : ''}><span class="track"></span>
        Kirim kwitansi ke WA &amp; email peserta${tip('Kalau pendaftar dari form online dan sudah lunas, n8n juga membuatkan akun belajar dan mengirim info akunnya.')}</label>
      <datalist id="dl-paym">${PAY_METHODS.map((p) => html`<option value="${p}"></option>`)}</datalist>`,
    foot: html`<a class="btn ghost" href="#/buat?from=${inv.id}" data-close data-tip="Isi kwitansi lengkap di form">Isi manual</a><span class="grow"></span>
      <button class="btn primary" type="button" id="pay-go">✅ Terbitkan kwitansi</button>`,
  });
  const amt = $('#pay-amount', m.el);
  amt.addEventListener('input', () => { const v = parseMoney(amt.value); amt.value = v ? fmtNum(v) : ''; });
  $$('[data-amt]', m.el).forEach((b) => b.addEventListener('click', () => { amt.value = fmtNum(b.dataset.amt); }));
  m.el.addEventListener('click', (e) => { if (e.target.closest('a[href^="#/"]')) m.close(); });
  $('#pay-go', m.el).addEventListener('click', async (e) => {
    const btn = e.target;
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span> Memproses…';
    try {
      const r = await api('POST', `/api/invoices/${inv.id}/pay`, { date: $('#pay-date', m.el).value, amount: parseMoney(amt.value), pay_method: $('#pay-method', m.el).value, send: $('#pay-send', m.el).checked });
      m.close();
      const full = r.invoice.status === 'PAID';
      openModal({
        title: 'Kwitansi terbit!', size: 'sm',
        body: html`<div class="success-hero"><div class="s-ic">${full ? '🎉' : '💸'}</div><h3>${full ? 'Invoice lunas' : 'Pembayaran sebagian tercatat'}</h3>
          <div class="doc-no">${r.kwitansi.number}</div><p class="muted">${r.kwitansi.student_name} · ${rupiah(r.kwitansi.amount)}</p>
          ${r.queued ? html`<p class="muted">📤 Kwitansi sedang dikirim ke WA &amp; email peserta.</p>` : ''}</div>`,
        foot: html`<button class="btn ghost" data-close type="button">Tutup</button><a class="btn primary" href="/print/${r.kwitansi.id}" target="_blank" rel="noopener">📄 Lihat kwitansi</a>`,
      });
      route();
    } catch (err) { toast(err.message, 'err'); btn.disabled = false; btn.innerHTML = '✅ Terbitkan kwitansi'; }
  });
}

// ================= PENDAFTAR =================
const ACCOUNT = { NONE: ['—', 'Belum'], PENDING: ['⏳', 'Sedang dibuat'], CREATED: ['✅', 'Sudah dibuat'], FAILED: ['⚠️', 'Gagal dibuat'], MANUAL: ['✋', 'Dibuat manual'] };
async function viewPendaftar(view) {
  const flt = app.pendaftar || (app.pendaftar = { q: '', status: '' });
  const s = app.me.settings;
  mount(view, html`
    <div class="page-head">
      <div><h1>Pendaftar</h1><p>Orang yang daftar lewat form online. Invoice dibuat &amp; dikirim otomatis.</p></div>
      <div class="actions"><a class="btn" href="#/pengaturan?sec=daftar">⚙️ Atur form &amp; harga</a></div>
    </div>
    <section class="card share-card">
      <div class="share-main">
        <div><b>Link form pendaftaran</b> <span class="badge ${s.registration_open ? 'paid' : 'void'}">${s.registration_open ? 'Dibuka' : 'Ditutup'}</span>
          <p class="muted mt0">Bagikan ke calon peserta lewat Instagram, WhatsApp, atau website.</p></div>
        <div class="input-group"><input readonly value="${app.me.register_url}" id="reg-url" aria-label="Link form pendaftaran"><button class="btn sm" type="button" id="copy-reg">📋 Salin</button><a class="btn sm ghost" href="${app.me.register_url}" target="_blank" rel="noopener">Buka ↗</a></div>
      </div>
      ${!app.me.notify ? html`<p class="callout mt12">⚙️ WhatsApp &amp; email otomatis belum aktif (N8N_EVENTS_URL kosong). Invoice tetap dibuat, tapi belum terkirim ke peserta.</p>` : ''}
    </section>
    <div class="filters mt14">
      <div class="search"><label class="sr-only" for="reg-q">Cari</label><input id="reg-q" placeholder="Cari nama, email, nomor WA, atau no. invoice…" value="${flt.q}"></div>
      <div class="seg small" role="tablist" aria-label="Status">
        ${[['', 'Semua'], ['UNPAID', '⏳ Belum bayar'], ['PAID', '✅ Lunas'], ['ACCOUNT', '👤 Akun belum beres']].map(([v, l]) => html`<button type="button" data-rs="${v}" aria-selected="${flt.status === v}">${l}</button>`)}
      </div>
    </div>
    <section class="card pad6">
      <div class="table-wrap"><table class="docs regs"><thead><tr><th>Daftar</th><th>Siswa</th><th>Kontak</th><th>Invoice</th><th>Kirim</th><th>Akun belajar</th><th class="ta-r">Aksi</th></tr></thead><tbody id="reg-rows"></tbody></table></div>
      <div id="reg-more" class="more-row"></div>
    </section>`);

  let offset = 0;
  let items = [];
  const load = async (append = false) => {
    if (!append) { offset = 0; items = []; }
    const r = await api('GET', '/api/registrations?' + new URLSearchParams({ q: flt.q, status: flt.status, limit: 50, offset }));
    items = items.concat(r.items);
    const tb = $('#reg-rows');
    if (!r.total) mount(tb, html`<tr><td colspan="7"><div class="empty"><div class="e-ic">📝</div>${flt.q || flt.status ? 'Tidak ada pendaftar yang cocok.' : 'Belum ada pendaftar. Bagikan link form di atas ya.'}</div></td></tr>`);
    else if (!append) mount(tb, html`${r.items.map(regRow)}`); else tb.insertAdjacentHTML('beforeend', html`${r.items.map(regRow)}`[RAW]);
    offset += r.items.length;
    mount($('#reg-more'), offset < r.total ? html`<button class="btn" id="reg-more-btn" type="button">Muat lebih banyak (${r.total - offset} lagi)</button>` : html`<span class="muted">${r.total} pendaftar</span>`);
    $('#reg-more-btn')?.addEventListener('click', () => load(true));
  };
  $('#copy-reg').addEventListener('click', () => copyText(app.me.register_url));
  let deb;
  $('#reg-q').addEventListener('input', (e) => { clearTimeout(deb); deb = setTimeout(() => { flt.q = e.target.value.trim(); load(); }, 250); });
  $$('[data-rs]').forEach((b) => b.addEventListener('click', () => { flt.status = b.dataset.rs; $$('[data-rs]').forEach((x) => x.setAttribute('aria-selected', String(x === b))); load(); }));
  $('#reg-rows').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = Number(b.dataset.id);
    if (b.dataset.act === 'pay') openPayModal(id);
    else if (b.dataset.act === 'send') openSendModal(id);
    else if (b.dataset.act === 'account') openAccountModal(items.find((x) => x.id === id));
  });
  await load();
}

function regRow(r) {
  const inv = r.invoice;
  const st = inv ? inv.status : 'VOID';
  const [aic, alabel] = ACCOUNT[r.account.status] || ['•', r.account.status];
  const created = new Date(r.created_at);
  return html`<tr class="${st === 'VOID' ? 'void' : ''}">
    <td data-l="Daftar">${created.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}<br><small class="muted">${created.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</small></td>
    <td data-l="Siswa"><b>${r.student_name}</b><br><small class="muted">${[r.grade, r.program].filter(Boolean).join(' · ')}</small>${r.parent_name ? html`<br><small>Ortu: ${r.parent_name}</small>` : ''}${r.note ? html` <span class="tip" data-tip="${r.note}" tabindex="0" aria-label="Catatan">✎</span>` : ''}</td>
    <td data-l="Kontak"><span class="nowrap">${r.whatsapp}</span><br><small class="muted">${r.email}</small></td>
    <td data-l="Invoice">${inv ? html`<span class="num">${inv.number}</span><br><span class="badge ${st.toLowerCase()}">${STATUS[st] || st}</span>${inv.remaining > 0 && st !== 'VOID' ? html` <small class="muted">sisa ${rupiah(inv.remaining)}</small>` : ''}` : '-'}</td>
    <td data-l="Kirim">${notifBadge(r.notif)}</td>
    <td data-l="Akun"><span class="acct ${r.account.status.toLowerCase()}" data-tip="${r.account.note || alabel}">${aic} ${r.account.username || alabel}</span></td>
    <td><div class="acts">
      ${inv ? html`<a class="btn sm" href="/print/${inv.id}" target="_blank" rel="noopener" data-tip="Lihat invoice">📄</a>` : ''}
      ${inv && st !== 'PAID' && st !== 'VOID' ? html`<button class="btn sm primary" type="button" data-act="pay" data-id="${inv.id}" data-tip="Peserta sudah transfer? Terbitkan kwitansi.">✅ Lunas</button>` : ''}
      ${inv && st !== 'VOID' ? html`<button class="btn sm ghost" type="button" data-act="send" data-id="${r.kwitansi_id || inv.id}" data-tip="${r.kwitansi_id ? 'Kirim ulang kwitansi / salin link' : 'Kirim ulang invoice / salin link'}">📤</button>` : ''}
      ${st === 'PAID' ? html`<button class="btn sm ghost" type="button" data-act="account" data-id="${r.id}" data-tip="Catat status akun belajar">👤</button>` : ''}
    </div></td>
  </tr>`;
}

function openAccountModal(r) {
  if (!r) return;
  const m = openModal({
    title: 'Akun belajar', size: 'sm',
    body: html`<p class="muted mt0">${r.student_name} · ${r.email}</p>
      <p class="callout">Akun dibuat otomatis oleh n8n di app/LMS saat invoice lunas. Kalau dibuat manual, catat di sini supaya rapi. <b>Jangan simpan password di sini.</b></p>
      <div class="fgrid tight mt12">
        <div class="field"><label for="ac-status">Status</label><select id="ac-status">${[['CREATED', '✅ Sudah dibuat'], ['MANUAL', '✋ Dibuat manual'], ['NONE', '— Belum']].map(([v, l]) => html`<option value="${v}" ${r.account.status === v ? raw('selected') : ''}>${l}</option>`)}</select></div>
        <div class="field"><label for="ac-user">Username / email login</label><input id="ac-user" maxlength="120" value="${r.account.username}"></div>
        <div class="field span2"><label for="ac-note">Catatan</label><input id="ac-note" maxlength="300" value="${r.account.note}"></div>
      </div>`,
    foot: html`<button class="btn ghost" data-close type="button">Batal</button><button class="btn primary" type="button" id="ac-save">Simpan</button>`,
  });
  $('#ac-save', m.el).addEventListener('click', async () => {
    try {
      await api('PUT', `/api/registrations/${r.id}/account`, { status: $('#ac-status', m.el).value, username: $('#ac-user', m.el).value, note: $('#ac-note', m.el).value });
      toast('Status akun disimpan.'); m.close(); route();
    } catch (e) { toast(e.message, 'err'); }
  });
}

// ---- Pengaturan: pendaftaran online, katalog, notifikasi ----
function regSettingsHtml(s) {
  return html`
    <section class="card mt14" id="sec-daftar">
      <div class="card-head"><h2>🌐 Pendaftaran online</h2>${tip('Form publik untuk calon peserta. Setelah daftar, invoice otomatis dibuat dan dikirim ke WA & email mereka.')}<span class="grow"></span><button class="btn sm primary" type="button" id="save-settings-2">💾 Simpan</button></div>
      <div class="fgrid">
        <div class="field span2"><label class="switch"><input type="checkbox" data-fb="registration_open" ${s.registration_open ? raw('checked') : ''}><span class="track"></span>Form pendaftaran dibuka</label>
          <span class="hint">Link: <a href="${app.me.register_url}" target="_blank" rel="noopener">${app.me.register_url}</a></span></div>
        <div class="field span2"><label class="switch"><input type="checkbox" data-fb="auto_send" ${s.auto_send ? raw('checked') : ''}><span class="track"></span>Kirim invoice otomatis ke peserta setelah daftar</label></div>
        <div class="field"><label for="f-admin_notify_email">Email notifikasi admin ${tip('Setiap ada pendaftar baru, ringkasannya dikirim ke email ini.')}</label><input id="f-admin_notify_email" data-f="admin_notify_email" type="email" maxlength="120" value="${s.admin_notify_email}" placeholder="admin@lembaga.com"></div>
        <div class="field"><label for="f-registration_daily_cap">Batas pendaftar per hari ${tip('Pengaman dari spam. Kalau tercapai, form menolak pendaftaran baru sampai besok.')}</label><input id="f-registration_daily_cap" data-f="registration_daily_cap" type="number" min="1" max="1000" inputmode="numeric" value="${s.registration_daily_cap}"></div>
        <div class="field span2"><label for="f-registration_intro">Teks pembuka form</label><textarea id="f-registration_intro" data-f="registration_intro" maxlength="600" rows="2">${s.registration_intro}</textarea></div>
        <div class="field span2"><label for="f-registration_thanks">Pesan setelah daftar</label><textarea id="f-registration_thanks" data-f="registration_thanks" maxlength="800" rows="3">${s.registration_thanks}</textarea></div>
      </div>
    </section>
    <section class="card mt14" id="sec-katalog">
      <div class="card-head"><h2>📚 Katalog program &amp; harga</h2>${tip('Pilihan program di form pendaftaran. Harga di sini otomatis jadi rincian invoice.')}<span class="grow"></span><button class="btn sm primary" type="button" id="cat-add">＋ Tambah program</button></div>
      <div class="table-wrap"><table class="docs"><thead><tr><th>Program</th><th>Paket</th><th class="ta-r">Harga</th><th class="ta-r">Total</th><th>Tampil</th><th class="ta-r">Aksi</th></tr></thead><tbody id="cat-rows"><tr><td colspan="6" class="muted">Memuat…</td></tr></tbody></table></div>
    </section>
    <section class="card mt14" id="sec-notif">
      <div class="card-head"><h2>📡 Pengiriman WA &amp; email (n8n)</h2>${tip('Semua pesan antre dulu di database lalu dikirim ke n8n. Kalau n8n mati, dicoba ulang otomatis sampai 6 kali.')}<span class="grow"></span><button class="btn sm ghost" type="button" id="ob-refresh">↻ Muat ulang</button></div>
      <div id="ob-body" class="muted">Memuat…</div>
    </section>`;
}

const EVENT_LABEL = { 'invoice.created': 'Invoice baru', 'payment.received': 'Kwitansi + akun', 'document.send': 'Kirim ulang' };
async function bindRegSettings(view) {
  const loadCat = async () => {
    const items = await api('GET', '/api/catalog');
    mount($('#cat-rows'), items.length ? html`${items.map((c) => html`<tr class="${c.active ? '' : 'void'}">
      <td data-l="Program"><b>${c.program}</b>${c.description ? html`<br><small class="muted">${c.description}</small>` : ''}</td>
      <td data-l="Paket">${c.package || '-'}</td>
      <td class="amt" data-l="Harga">${c.qty} × ${rupiah(c.price)}</td>
      <td class="amt" data-l="Total"><b>${rupiah(c.total)}</b></td>
      <td data-l="Tampil"><span class="badge ${c.active ? 'paid' : 'void'}">${c.active ? 'Ya' : 'Disembunyikan'}</span></td>
      <td><div class="acts"><button class="btn sm ghost" type="button" data-cat-edit="${c.id}">✏️</button><button class="btn sm ghost danger" type="button" data-cat-del="${c.id}" data-name="${c.program}">🗑️</button></div></td></tr>`)}`
      : html`<tr><td colspan="6"><div class="empty"><div class="e-ic">📚</div>Belum ada program. Tambahkan minimal satu supaya form pendaftaran bisa dipakai.</div></td></tr>`);
    $('#cat-rows').onclick = async (e) => {
      const ed = e.target.closest('[data-cat-edit]');
      const del = e.target.closest('[data-cat-del]');
      if (ed) openCatalogModal(items.find((x) => x.id === Number(ed.dataset.catEdit)), loadCat);
      if (del) {
        const ok = await confirmModal({ title: 'Hapus program?', message: `"${del.dataset.name}" hilang dari form pendaftaran. Invoice yang sudah terbit tidak berubah. Mau sembunyikan saja? Pakai ✏️ lalu matikan "Tampil".`, okText: 'Hapus', danger: true });
        if (!ok) return;
        try { await api('DELETE', `/api/catalog/${del.dataset.catDel}`); toast('Program dihapus.'); loadCat(); } catch (err) { toast(err.message, 'err'); }
      }
    };
  };
  const loadOb = async () => {
    const r = await api('GET', '/api/outbox?limit=15');
    mount($('#ob-body'), html`
      <div class="ob-sum">${r.connected ? html`<span class="badge paid">Tersambung ke n8n</span>` : html`<span class="badge void">Belum tersambung</span> <small>Isi N8N_EVENTS_URL di .env server.</small>`}
        ${r.summary.pending ? html`<span class="badge partial">${r.summary.pending} antre</span>` : ''}${r.summary.failed ? html`<span class="badge overdue">${r.summary.failed} gagal</span>` : ''}</div>
      ${r.items.length ? html`<div class="table-wrap mt8"><table class="docs"><thead><tr><th>Waktu</th><th>Jenis</th><th>Dokumen</th><th>Status</th><th class="ta-r"></th></tr></thead><tbody>
        ${r.items.map((o) => html`<tr><td data-l="Waktu">${new Date(o.created_at).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td><td data-l="Jenis">${EVENT_LABEL[o.event] || o.event}</td><td data-l="Dokumen"><span class="num">${o.number}</span></td><td data-l="Status">${notifBadge(o)}</td>
          <td>${o.status === 'FAILED' || o.status === 'SKIPPED' ? html`<button class="btn sm ghost" type="button" data-retry="${o.id}">↻ Coba lagi</button>` : ''}</td></tr>`)}
      </tbody></table></div>` : html`<p class="muted">Belum ada pengiriman.</p>`}`);
    $('#ob-body').onclick = async (e) => {
      const b = e.target.closest('[data-retry]');
      if (!b) return;
      try { await api('POST', `/api/outbox/${b.dataset.retry}/retry`); toast('Dicoba kirim lagi.'); setTimeout(loadOb, 1500); } catch (err) { toast(err.message, 'err'); }
    };
  };
  $('#cat-add').addEventListener('click', () => openCatalogModal(null, loadCat));
  $('#ob-refresh').addEventListener('click', loadOb);
  await Promise.all([loadCat(), loadOb()]);
}

function openCatalogModal(c, done) {
  const v = c || { program: '', package: '', qty: 8, unit: 'sesi', price: '', description: '', active: true, sort: 0 };
  const m = openModal({
    title: c ? 'Ubah program' : 'Tambah program', size: 'sm',
    body: html`<div class="fgrid tight">
      <div class="field span2"><label for="c-program">Nama program<span class="req">*</span></label><input id="c-program" maxlength="160" value="${v.program}" placeholder="mis. Les Privat Matematika SMP"></div>
      <div class="field"><label for="c-package">Nama paket</label><input id="c-package" maxlength="80" value="${v.package}" placeholder="mis. 16 sesi"></div>
      <div class="field"><label for="c-sort">Urutan ${tip('Angka kecil tampil paling atas.')}</label><input id="c-sort" type="number" inputmode="numeric" value="${v.sort}"></div>
      <div class="field"><label for="c-qty">Jumlah<span class="req">*</span></label><div class="input-group"><input id="c-qty" type="number" min="1" step="1" inputmode="numeric" value="${v.qty}"><input id="c-unit" class="unit" maxlength="20" value="${v.unit}" aria-label="Satuan"></div></div>
      <div class="field"><label for="c-price">Harga per satuan<span class="req">*</span></label><div class="input-group"><span class="prefix">Rp</span><input id="c-price" class="money" inputmode="numeric" value="${v.price ? fmtNum(v.price) : ''}"></div></div>
      <div class="field span2"><label for="c-desc">Keterangan singkat</label><input id="c-desc" maxlength="300" value="${v.description}" placeholder="mis. Online via Zoom, 90 menit/sesi"></div>
      <div class="field span2"><label class="switch"><input type="checkbox" id="c-active" ${v.active ? raw('checked') : ''}><span class="track"></span>Tampil di form pendaftaran</label></div>
      <div class="field span2"><div class="sum-row"><span class="muted">Total yang dibayar peserta</span><b id="c-total">Rp 0</b></div></div>
    </div>`,
    foot: html`<button class="btn ghost" data-close type="button">Batal</button><button class="btn primary" type="button" id="c-save">Simpan</button>`,
  });
  const total = () => { $('#c-total', m.el).textContent = rupiah((Number($('#c-qty', m.el).value) || 0) * parseMoney($('#c-price', m.el).value)); };
  $('#c-price', m.el).addEventListener('input', (e) => { const n = parseMoney(e.target.value); e.target.value = n ? fmtNum(n) : ''; total(); });
  $('#c-qty', m.el).addEventListener('input', total);
  total();
  $('#c-save', m.el).addEventListener('click', async () => {
    const body = { program: $('#c-program', m.el).value, package: $('#c-package', m.el).value, qty: Number($('#c-qty', m.el).value), unit: $('#c-unit', m.el).value, price: parseMoney($('#c-price', m.el).value), description: $('#c-desc', m.el).value, active: $('#c-active', m.el).checked, sort: Number($('#c-sort', m.el).value) || 0 };
    try { await api(c ? 'PUT' : 'POST', c ? `/api/catalog/${c.id}` : '/api/catalog', body); toast('Program tersimpan.'); m.close(); done(); } catch (e) { toast(e.message, 'err'); }
  });
}

// ================= PENGATURAN =================
async function viewPengaturan(view, params) {
  const { settings: s, assets } = await api('GET', '/api/settings');
  const F = (o) => fld(s, o);
  const asset = (name, title, hint) => html`<div class="asset">
    <b>${title}</b><span class="hint muted">${hint}</span>
    <div class="prev">${assets[name] ? html`<img src="/brand/${name}?v=${encodeURIComponent(assets[name])}" alt="${title}">` : name === 'logo' ? html`<img src="/assets/logo-default.jpg" alt="Logo bawaan">` : html`<span class="none">Belum diunggah</span>`}</div>
    <div class="a-acts"><label class="btn sm" tabindex="0">⬆️ Unggah<input type="file" accept="image/png,image/jpeg,image/webp" data-asset="${name}" hidden></label>
    ${assets[name] ? html`<button class="btn sm ghost danger" type="button" data-asset-del="${name}">Hapus</button>` : ''}</div></div>`;

  mount(view, html`
    <div class="page-head"><div><h1>Pengaturan</h1><p>Isi sekali, dipakai di semua invoice &amp; kwitansi.</p></div>
      <div class="actions"><button class="btn primary" id="save-settings" type="button">💾 Simpan pengaturan</button></div></div>
    <form id="settings-form" class="settings-grid" novalidate>
      <section class="card">
        <div class="card-head"><h2>🏫 Profil lembaga</h2>${tip('Tampil di kop invoice.')}</div>
        <div class="fgrid">
          ${F({ name: 'company_name', label: 'Nama lembaga', max: 80 })}
          ${F({ name: 'brand_title', label: 'Judul kop', max: 80, tip: 'Teks hijau besar di kanan atas invoice, mis. CREYA EDU.' })}
          ${F({ name: 'tagline', label: 'Tagline', max: 120 })}
          ${F({ name: 'website', label: 'Website', max: 120 })}
          ${F({ name: 'email', label: 'Email resmi', type: 'email', max: 120 })}
          ${F({ name: 'service_line', label: 'Layanan', max: 160, ph: 'Online, Offline Cabang, dan Home Visit' })}
        </div>
      </section>
      <section class="card">
        <div class="card-head"><h2>🏦 Rekening &amp; penandatangan</h2>${tip('Rekening tampil di invoice. Penandatangan tampil di kolom tanda tangan.')}</div>
        <div class="fgrid">
          ${F({ name: 'bank_name', label: 'Bank', max: 60, ph: 'mis. BCA' })}
          ${F({ name: 'bank_account', label: 'No. rekening', max: 40, inputmode: 'numeric' })}
          ${F({ name: 'bank_holder', label: 'Atas nama', max: 120, span: true })}
          ${F({ name: 'signer_name', label: 'Nama penandatangan', max: 120 })}
          ${F({ name: 'signer_title', label: 'Jabatan', max: 80 })}
          ${F({ name: 'admin_finance', label: 'Admin finance (default)', max: 120 })}
          ${F({ name: 'kw_created_by', label: '"Dibuat oleh" di kwitansi', max: 120 })}
        </div>
      </section>
      <section class="card">
        <div class="card-head"><h2>🔢 Penomoran &amp; default</h2>${tip('Kode: {YYYY}=tahun, {YY}=2 digit tahun, {MM}=bulan, {SEQ}=nomor urut 4 digit (reset tiap tahun). {SEQ} wajib ada.')}</div>
        <div class="fgrid">
          ${F({ name: 'invoice_format', label: 'Format no. invoice', max: 60, hint: 'Contoh hasil: INV/CE/2026/0019' })}
          ${F({ name: 'kwitansi_format', label: 'Format no. kwitansi', max: 60, hint: 'Contoh hasil: KW/CREYAEDU/0014/12/2026' })}
          ${F({ name: 'student_id_format', label: 'Format ID siswa', max: 40, hint: 'Contoh hasil: CE-SIS-0014' })}
          ${F({ name: 'due_days', label: 'Jatuh tempo default (hari)', type: 'number', inputmode: 'numeric', tip: 'Jatuh tempo = tanggal invoice + sekian hari. Isi 0 kalau harus bayar di hari yang sama.' })}
          ${F({ name: 'default_pay_method', label: 'Metode bayar default', list: 'dl-pay2', max: 60 })}
          ${F({ name: 'kwitansi_payment_note', label: 'Keterangan default kwitansi', max: 200 })}
        </div>
      </section>
      <section class="card">
        <div class="card-head"><h2>📝 Catatan resmi</h2></div>
        <div class="fgrid">
          ${F({ name: 'invoice_notes', label: 'Catatan invoice (1 baris = 1 poin)', type: 'textarea', rows: 4, max: 2000, span: true })}
          ${F({ name: 'kwitansi_note', label: 'Catatan resmi kwitansi', type: 'textarea', rows: 5, max: 2000, span: true })}
        </div>
      </section>
    </form>
    <datalist id="dl-pay2">${PAY_METHODS.map((p) => html`<option value="${p}"></option>`)}</datalist>
    <div id="reg-settings">${regSettingsHtml(s)}</div>

    <section class="card mt14">
      <div class="card-head"><h2>🎨 Logo, tanda tangan &amp; stempel</h2>${tip('Disimpan aman di database server (tidak di kode). PNG transparan paling bagus. Maks 1 MB.')}</div>
      <div class="asset-grid">
        ${asset('logo', 'Logo', 'Kop invoice & kwitansi')}
        ${asset('signature', 'Tanda tangan', 'Latar transparan lebih rapi')}
        ${asset('stamp', 'Stempel', 'Muncul di kwitansi')}
      </div>
    </section>

    <div class="settings-grid mt14">
      <section class="card">
        <div class="card-head"><h2>🔐 Ganti password</h2>${tip('Minimal 10 karakter, campuran huruf dan angka. Perangkat lain otomatis logout.')}</div>
        <form id="pw-form" class="fgrid" autocomplete="on">
          <div class="field"><label for="pw-cur">Password lama</label><input id="pw-cur" type="password" autocomplete="current-password" maxlength="200"></div>
          <div class="field"><label for="pw-new">Password baru</label><input id="pw-new" type="password" autocomplete="new-password" maxlength="200" minlength="10"></div>
          <div class="field span2"><button class="btn" type="submit">Ganti password</button></div>
        </form>
      </section>
      <section class="card">
        <div class="card-head"><h2>💾 Backup data</h2>${tip('Unduh salinan lengkap database (semua dokumen + pengaturan). Simpan di tempat aman.')}</div>
        <p class="muted mt0">Disarankan backup rutin tiap akhir bulan setelah export rekap.</p>
        <a class="btn" href="/api/backup">⬇️ Unduh backup database</a>
      </section>
    </div>`);

  bindRegSettings(view).catch((e) => toast(e.message, 'err'));
  $('#save-settings-2').addEventListener('click', () => $('#save-settings').click());
  if (params && params.get('sec') === 'daftar') requestAnimationFrame(() => $('#sec-daftar')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  $$('#reg-settings [data-fb]').forEach((el) => el.addEventListener('change', () => toast('Jangan lupa klik 💾 Simpan pengaturan.', 'info')));
  $('#save-settings').addEventListener('click', async () => {
    const data = {};
    $$('#settings-form [data-f], #reg-settings [data-f]').forEach((el) => { data[el.dataset.f] = el.value; });
    $$('#reg-settings [data-fb]').forEach((el) => { data[el.dataset.fb] = el.checked; });
    data.due_days = Number(data.due_days);
    data.registration_daily_cap = Number(data.registration_daily_cap);
    try {
      const r = await api('PUT', '/api/settings', data);
      app.me.settings = r.settings;
      toast('Pengaturan tersimpan.');
    } catch (e) { toast(e.message, 'err'); }
  });
  view.addEventListener('change', async (e) => {
    const inp = e.target.closest('[data-asset]');
    if (!inp || !inp.files[0]) return;
    const file = inp.files[0];
    if (file.size > 1024 * 1024) { toast('Ukuran gambar maksimal 1 MB.', 'err'); return; }
    const dataUrl = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(file); });
    try { const r = await api('PUT', `/api/assets/${inp.dataset.asset}`, { dataUrl }); app.me.assets = r.assets; toast('Gambar tersimpan.'); route(); } catch (err) { toast(err.message, 'err'); }
  });
  view.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-asset-del]');
    if (!b) return;
    const ok = await confirmModal({ title: 'Hapus gambar?', message: 'Gambar ini tidak akan tampil lagi di dokumen.', okText: 'Hapus', danger: true });
    if (!ok) return;
    try { const r = await api('DELETE', `/api/assets/${b.dataset.assetDel}`); app.me.assets = r.assets; route(); } catch (err) { toast(err.message, 'err'); }
  });
  $$('.asset label.btn').forEach((l) => l.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('input', l).click(); } }));
  $('#pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('POST', '/api/password', { current: $('#pw-cur').value, next: $('#pw-new').value });
      $('#pw-cur').value = ''; $('#pw-new').value = '';
      toast('Password diganti. Perangkat lain sudah dikeluarkan.');
    } catch (err) { toast(err.message, 'err'); }
  });
}

function updateRegBadge() {
  const n = app.me.reg_counts ? app.me.reg_counts.unpaid : 0;
  const b = $('#reg-badge');
  if (b) { b.hidden = !n; b.textContent = n > 99 ? '99+' : String(n); b.title = `${n} pendaftar belum bayar`; }
}

// ================= Boot =================
async function boot() {
  try { app.me = await api('GET', '/api/me'); } catch { return; }
  $('#user-name').textContent = app.me.user.name;
  $('#avatar').textContent = (app.me.user.name || 'A').trim().charAt(0).toUpperCase();
  $('#btn-guide').addEventListener('click', () => openGuide(app.route === 'buat' ? (app.compose?.mode || 'invoice') : app.route === 'riwayat' ? 'data' : 'mulai'));
  $('#btn-logout').addEventListener('click', async () => { try { await api('POST', '/api/logout'); } finally { sessionStorage.removeItem('cpay-draft'); location.href = '/login'; } });
  $('#btn-wide').addEventListener('click', () => $('#window').classList.toggle('wide'));
  updateRegBadge();
  const clock = () => { $('#clock').textContent = new Date().toLocaleString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  clock(); setInterval(clock, 30e3);
  addEventListener('hashchange', route);
  await route();
  if (!localStorage.getItem('cpay-guided')) { localStorage.setItem('cpay-guided', '1'); openGuide('mulai'); }
}
boot();
