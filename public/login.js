(function () {
  var form = document.getElementById('login-form');
  var err = document.getElementById('err');
  var btn = document.getElementById('btn-login');
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    err.textContent = '';
    btn.disabled = true;
    btn.textContent = 'Memeriksa…';
    fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ username: form.username.value, password: form.password.value })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.ok) { location.href = '/'; return; }
        err.textContent = j.error || 'Gagal masuk.';
        form.password.value = '';
        form.password.focus();
      });
    }).catch(function () {
      err.textContent = 'Koneksi bermasalah. Coba lagi.';
    }).finally(function () {
      btn.disabled = false;
      btn.textContent = 'Masuk';
    });
  });
})();
