(function () {
  var b = document.getElementById('btn-print');
  if (b) b.addEventListener('click', function () { window.print(); });
  // Di layar HP, kecilkan kertas A4 supaya muat tanpa geser ke samping (tidak mempengaruhi hasil cetak).
  function fit() {
    var s = document.querySelector('.sheet');
    if (!s) return;
    var w = 210 * 96 / 25.4;
    var avail = document.documentElement.clientWidth - 16;
    s.style.zoom = avail < w ? String(avail / w) : '';
  }
  fit();
  window.addEventListener('resize', fit);
  window.addEventListener('beforeprint', function () { var s = document.querySelector('.sheet'); if (s) s.style.zoom = ''; });
  window.addEventListener('afterprint', fit);
  if (/[?&]print=1/.test(location.search)) setTimeout(function () { window.print(); }, 500);
})();
