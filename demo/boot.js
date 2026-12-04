// Titik masuk demo: nyalakan SQLite (sql.js), jalankan "server" di browser, lalu aplikasi asli.
import initSqlJs from 'sql.js/dist/sql-asm.js';

const safeStore = (s) => {
  const mem = new Map();
  try { const k = '__t'; s.setItem(k, '1'); s.removeItem(k); return s; } catch {
    return { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  }
};
window.__ls = safeStore(window.localStorage);
window.__ss = safeStore(window.sessionStorage);

const loading = document.getElementById('demo-loading');

async function main() {
  globalThis.__SQL = await initSqlJs();
  const be = await import('./backend.js');
  window.__demoFetch = be.demoFetch;
  window.__demoLogout = () => { window.__cpay && window.__cpay.toast('Mode demo: tombol Keluar dimatikan. Di versi live, ini mengakhiri sesi login.', 'info'); };
  await import('../public/app.js');
  if (loading) loading.remove();
  wireDemo(be);
}

function wireDemo(be) {
  const { openModal, toast } = window.__cpay;

  // Gambar /brand/* dan logo bawaan -> data URL demo
  const fixImgs = (root) => root.querySelectorAll && root.querySelectorAll('img[src^="/brand/"], img[src^="/assets/"]').forEach((img) => {
    const fixed = be.fixUrls(`"${img.getAttribute('src')}"`).slice(1, -1);
    if (fixed !== img.getAttribute('src')) img.src = fixed;
  });
  const mo = new MutationObserver((list) => { for (const m of list) m.addedNodes.forEach((n) => { if (n.nodeType === 1) { if (n.tagName === 'IMG') fixImgs(n.parentNode || n); else fixImgs(n); } }); });
  mo.observe(document.body, { childList: true, subtree: true });
  fixImgs(document);

  // Tautan yang di versi live membuka halaman server
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    const href = a.getAttribute('href');
    const pm = /^\/print\/(\d+)(\?print=1)?/.exec(href);
    if (pm) {
      e.preventDefault();
      document.querySelectorAll('.modal-backdrop').forEach((b) => b.remove());
      openPrint(Number(pm[1]));
    } else if (href.startsWith('/api/export') || href.startsWith('/api/backup')) {
      e.preventDefault();
      setTimeout(() => toast(href.includes('backup')
        ? 'Mode demo: backup database tidak bisa diunduh dari halaman pratinjau. Di versi live langsung terunduh.'
        : 'Mode demo: file Excel tidak bisa diunduh dari halaman pratinjau. Di versi live, file .xlsx 4 sheet langsung terunduh.', 'info'), 50);
    }
  }, true);

  function openPrint(id) {
    const r = be.printHtml(id);
    if (!r) { toast('Dokumen tidak ditemukan.', 'err'); return; }
    openModal({
      title: r.doc.number, size: 'wide', body: '',
      onOpen: (m) => {
        const body = m.el.querySelector('.modal-body');
        body.classList.add('demo-print-body');
        const note = document.createElement('p');
        note.className = 'demo-note';
        note.textContent = 'Ini tampilan dokumen siap cetak. Di versi live, tombol "Unduh PDF / Cetak" membuka jendela Simpan sebagai PDF (A4).';
        const fr = document.createElement('iframe');
        fr.className = 'demo-print-frame';
        fr.setAttribute('sandbox', 'allow-same-origin');
        fr.title = 'Dokumen ' + r.doc.number;
        fr.srcdoc = r.html;
        body.append(note, fr);
        const foot = document.createElement('div');
        foot.className = 'modal-foot';
        const edit = document.createElement('a');
        edit.className = 'btn ghost'; edit.href = `#/buat?edit=${id}`; edit.textContent = '✏️ Edit'; edit.setAttribute('data-close', '');
        const pdf = document.createElement('button');
        pdf.className = 'btn primary'; pdf.type = 'button'; pdf.textContent = '📄 Unduh PDF / Cetak';
        pdf.addEventListener('click', () => toast('Mode demo: jendela cetak diblokir di halaman pratinjau. Di versi live, file PDF langsung tersimpan dengan nama rapi.', 'info'));
        if (r.doc.voided_at) edit.hidden = true;
        foot.append(edit, pdf);
        m.el.querySelector('.modal').append(foot);
        const fit = () => {
          const doc = fr.contentDocument; const sheet = doc && doc.querySelector('.sheet');
          if (!sheet) return;
          const w = 210 * 96 / 25.4; const avail = fr.clientWidth - 8;
          sheet.style.zoom = avail < w ? String(avail / w) : '';
          fr.style.height = Math.min(doc.documentElement.scrollHeight + 8, 2400) + 'px';
        };
        fr.addEventListener('load', () => { fit(); setTimeout(fit, 120); });
      },
    });
  }

  // Pita "mode demo" + reset data
  const bar = document.createElement('div');
  bar.className = 'demo-pill';
  bar.innerHTML = '<span><b>Mode demo</b> · data contoh, tersimpan di browser ini saja</span><button type="button" class="btn sm ghost" id="demo-reset">Reset data</button>';
  document.querySelector('.menubar').insertBefore(bar, document.querySelector('.mb-spacer'));
  document.getElementById('demo-reset').addEventListener('click', () => {
    be.resetDemo(); window.__ss.removeItem('cpay-draft'); location.hash = '#/dashboard'; location.reload();
  });
}

main().catch((e) => {
  console.error(e);
  if (loading) loading.innerHTML = '<p>Demo gagal dimuat. Coba muat ulang halaman.</p>';
});
