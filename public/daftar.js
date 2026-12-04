/* Form pendaftaran publik CreyativePay (tanpa login). Semua teks dari server di-escape. */
(function () {
  'use strict';
  var root = document.getElementById('reg-root');
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var rupiah = function (n) { return 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID'); };
  var BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  var longDate = function (iso) { return /^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? (+iso.slice(8)) + ' ' + BULAN[+iso.slice(5, 7) - 1] + ' ' + iso.slice(0, 4) : ''; };
  var GRADES = ['TK', 'SD Kelas 1', 'SD Kelas 2', 'SD Kelas 3', 'SD Kelas 4', 'SD Kelas 5', 'SD Kelas 6', 'SMP Kelas 7', 'SMP Kelas 8', 'SMP Kelas 9', 'SMA Kelas 10', 'SMA Kelas 11', 'SMA Kelas 12', 'Gap Year / Alumni', 'Mahasiswa', 'Umum / Dewasa'];
  var form, cfg, tsToken = '';

  function api(method, url, body) {
    return fetch(url, { method: method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || 'Gagal (' + r.status + ')'); e.fields = j.fields; throw e; } return j; }); });
  }

  function head() {
    return '<div class="reg-head"><img class="reg-logo" src="' + esc(cfg.logo) + '" alt=""><div><h1>' + esc(cfg.company) + '</h1>' +
      (cfg.tagline ? '<p class="muted">' + esc(cfg.tagline) + '</p>' : '') + '</div></div>';
  }

  function renderClosed() {
    root.innerHTML = head() + '<div class="empty"><div class="e-ic">🗓️</div><b>Pendaftaran online sedang ditutup.</b><br>Silakan hubungi admin' + (cfg.website ? ' atau kunjungi ' + esc(cfg.website) : '') + '.</div>';
  }

  function field(id, label, input, req, hint) {
    return '<div class="field" data-for="' + id + '"><label for="' + id + '">' + esc(label) + (req ? '<span class="req">*</span>' : '') + '</label>' + input +
      (hint ? '<span class="hint">' + esc(hint) + '</span>' : '') + '<span class="f-err" id="err-' + id + '" role="alert"></span></div>';
  }

  function renderForm() {
    var progs = cfg.catalog.map(function (c) {
      return '<label class="prog"><input type="radio" name="catalog_id" value="' + c.id + '">' +
        '<span class="p-body"><b>' + esc(c.program) + '</b>' +
        '<span class="p-meta">' + esc(c.package || (c.qty + ' ' + c.unit)) + ' · ' + esc(c.qty) + ' × ' + rupiah(c.price) + '</span>' +
        (c.description ? '<span class="p-desc">' + esc(c.description) + '</span>' : '') +
        '</span><span class="p-price">' + rupiah(c.total) + '</span></label>';
    }).join('');
    root.innerHTML = head() +
      '<p class="reg-intro">' + esc(cfg.intro) + '</p>' +
      '<form id="reg-form" novalidate autocomplete="on">' +
      '<section class="reg-sec"><h2><span class="num-badge">1</span> Pilih program</h2><div class="progs" role="radiogroup" aria-label="Program">' + progs + '</div><span class="f-err" id="err-catalog_id" role="alert"></span></section>' +
      '<section class="reg-sec"><h2><span class="num-badge">2</span> Data siswa</h2><div class="fgrid">' +
        field('student_name', 'Nama lengkap siswa', '<input id="student_name" name="student_name" maxlength="120" autocomplete="name" required>', true) +
        field('grade', 'Jenjang / kelas', '<input id="grade" name="grade" maxlength="60" list="dl-grade" placeholder="mis. SMP Kelas 8">', false) +
        field('parent_name', 'Nama orang tua / wali', '<input id="parent_name" name="parent_name" maxlength="120" placeholder="Kosongkan kalau siswa membayar sendiri">', false, 'Nama ini tertulis di invoice sebagai pembayar.') +
        field('whatsapp', 'Nomor WhatsApp', '<input id="whatsapp" name="whatsapp" inputmode="tel" maxlength="20" autocomplete="tel" placeholder="0812 3456 7890" required>', true, 'Invoice dikirim ke nomor ini.') +
        field('email', 'Email', '<input id="email" name="email" type="email" maxlength="120" autocomplete="email" placeholder="nama@email.com" required>', true, 'Akun belajar dan kwitansi juga dikirim ke email ini.') +
        field('address', 'Alamat (opsional)', '<input id="address" name="address" maxlength="300" autocomplete="street-address">', false) +
        '<div class="span2">' + field('note', 'Catatan (opsional)', '<textarea id="note" name="note" maxlength="500" rows="2" placeholder="mis. jadwal yang diinginkan, online/offline"></textarea>', false) + '</div>' +
        '<div class="hp" aria-hidden="true"><label for="website">Website</label><input id="website" name="website" tabindex="-1" autocomplete="off"></div>' +
      '</div></section>' +
      '<section class="reg-sec reg-sum"><div class="sum-row"><span>Total yang dibayar</span><b id="sum-total">Rp 0</b></div><div class="sum-prog muted" id="sum-prog">Belum pilih program</div>' +
        '<label class="check"><input type="checkbox" id="consent"> <span>Saya setuju data ini dipakai untuk pendaftaran dan dihubungi lewat WhatsApp/email.</span></label><span class="f-err" id="err-consent" role="alert"></span>' +
        (cfg.turnstile ? '<div id="ts-box" class="ts-box"></div>' : '') +
        '<div class="form-err" id="form-err" role="alert"></div>' +
        '<button class="btn primary lg" type="submit" id="btn-submit">Daftar &amp; kirim invoice</button></section>' +
      '</form><datalist id="dl-grade">' + GRADES.map(function (g) { return '<option value="' + esc(g) + '"></option>'; }).join('') + '</datalist>';
    form = document.getElementById('reg-form');
    form.addEventListener('change', updateSum);
    form.addEventListener('submit', submit);
    form.addEventListener('input', function (e) { var f = e.target.closest('.field'); if (f) { f.classList.remove('bad'); var er = f.querySelector('.f-err'); if (er) er.textContent = ''; } });
    if (cfg.catalog.length === 1) { form.querySelector('input[name=catalog_id]').checked = true; }
    updateSum();
    if (cfg.turnstile) loadTurnstile();
  }

  function loadTurnstile() {
    window.onCpayTs = function () {
      window.turnstile.render('#ts-box', { sitekey: cfg.turnstile, callback: function (t) { tsToken = t; }, 'expired-callback': function () { tsToken = ''; } });
    };
    var s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onCpayTs&render=explicit';
    s.async = true;
    document.head.appendChild(s);
  }

  function selected() {
    var r = form.querySelector('input[name=catalog_id]:checked');
    return r ? cfg.catalog.filter(function (c) { return String(c.id) === r.value; })[0] : null;
  }
  function updateSum() {
    var c = selected();
    form.querySelectorAll('.prog').forEach(function (l) { l.classList.toggle('on', l.querySelector('input').checked); });
    document.getElementById('sum-total').textContent = rupiah(c ? c.total : 0);
    document.getElementById('sum-prog').textContent = c ? c.program + (c.package ? ' · ' + c.package : '') : 'Belum pilih program';
  }

  function showErrors(fields) {
    var first = null;
    Object.keys(fields || {}).forEach(function (k) {
      var el = document.getElementById('err-' + k);
      if (el) { el.textContent = fields[k]; var f = el.closest('.field'); if (f) f.classList.add('bad'); first = first || el; }
    });
    if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function submit(e) {
    e.preventDefault();
    var c = selected();
    var v = function (id) { return document.getElementById(id).value.trim(); };
    var body = {
      catalog_id: c ? c.id : 0, student_name: v('student_name'), grade: v('grade'), parent_name: v('parent_name'), whatsapp: v('whatsapp'),
      email: v('email'), address: v('address'), note: v('note'), consent: document.getElementById('consent').checked,
      website: document.getElementById('website').value, form_token: cfg.form_token, turnstile: tsToken,
    };
    var errs = {};
    if (!c) errs.catalog_id = 'Pilih program yang mau diikuti.';
    if (body.student_name.length < 2) errs.student_name = 'Isi nama lengkap siswa.';
    if (!/^(\+?62|0)?8[\d\s-]{7,15}$/.test(body.whatsapp)) errs.whatsapp = 'Nomor WhatsApp tidak valid. Contoh: 0812 3456 7890.';
    if (!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(body.email)) errs.email = 'Alamat email tidak valid.';
    if (!body.consent) errs.consent = 'Centang persetujuan dulu ya.';
    if (cfg.turnstile && !tsToken) errs.consent = errs.consent || 'Tunggu verifikasi anti-robot selesai.';
    if (Object.keys(errs).length) { showErrors(errs); return; }
    var btn = document.getElementById('btn-submit');
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span> Mengirim…';
    document.getElementById('form-err').textContent = '';
    api('POST', '/api/public/register', body).then(renderDone).catch(function (err) {
      btn.disabled = false; btn.innerHTML = 'Daftar &amp; kirim invoice';
      document.getElementById('form-err').textContent = err.message;
      if (err.fields) showErrors(err.fields);
      if (window.turnstile && cfg.turnstile) { try { window.turnstile.reset('#ts-box'); } catch (x) { /* */ } tsToken = ''; }
    });
  }

  function renderDone(r) {
    if (!r.number) { root.innerHTML = head() + '<div class="empty"><div class="e-ic">✅</div>Terima kasih!</div>'; return; }
    var bank = r.bank && r.bank.name && r.bank.account ? '<div class="bank-box"><span class="muted">Transfer ke</span><b>' + esc(r.bank.name) + ' ' + esc(r.bank.account) + '</b>' + (r.bank.holder ? '<span>a.n. ' + esc(r.bank.holder) + '</span>' : '') + '</div>' : '';
    root.innerHTML = head() +
      '<div class="success-hero"><div class="s-ic">🎉</div><h3>Pendaftaran berhasil!</h3><div class="doc-no">' + esc(r.number) + '</div>' +
      '<p class="muted">' + esc(r.student_name) + ' · ' + esc(r.program) + (r.package ? ' (' + esc(r.package) + ')' : '') + '</p></div>' +
      '<div class="reg-sum"><div class="sum-row"><span>Total tagihan</span><b>' + rupiah(r.amount) + '</b></div>' +
      (r.due_date ? '<div class="muted">Bayar sebelum <b>' + esc(longDate(r.due_date)) + '</b></div>' : '') + bank + '</div>' +
      '<p class="reg-intro">' + esc(r.thanks) + '</p>' +
      (r.sent ? '<p class="muted">📲 Invoice juga dikirim ke WhatsApp <b>' + esc(r.whatsapp) + '</b> dan email <b>' + esc(r.email) + '</b>.</p>' : '') +
      '<a class="btn primary lg" href="' + esc(r.link) + '" target="_blank" rel="noopener">🧾 Lihat &amp; unduh invoice</a>';
    root.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  api('GET', '/api/public/form').then(function (c) {
    cfg = c;
    document.title = 'Pendaftaran · ' + c.company;
    if (!c.open || !c.catalog.length) renderClosed(); else renderForm();
  }).catch(function () {
    root.innerHTML = '<div class="empty"><div class="e-ic">😵</div>Formulir gagal dimuat. Periksa koneksi lalu muat ulang halaman.</div>';
  });
})();
