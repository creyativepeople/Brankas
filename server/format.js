// Helper format angka, tanggal, dan terbilang (Bahasa Indonesia).

const SATUAN = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas'];

function words(n) {
  if (n < 12) return SATUAN[n];
  if (n < 20) return words(n - 10) + ' Belas';
  if (n < 100) return words(Math.floor(n / 10)) + ' Puluh' + (n % 10 ? ' ' + words(n % 10) : '');
  if (n < 200) return 'Seratus' + (n - 100 ? ' ' + words(n - 100) : '');
  if (n < 1000) return words(Math.floor(n / 100)) + ' Ratus' + (n % 100 ? ' ' + words(n % 100) : '');
  if (n < 2000) return 'Seribu' + (n - 1000 ? ' ' + words(n - 1000) : '');
  const units = [[1e12, 'Triliun'], [1e9, 'Miliar'], [1e6, 'Juta'], [1e3, 'Ribu']];
  for (const [v, name] of units) {
    if (n >= v) {
      const head = Math.floor(n / v);
      const rest = n % v;
      return words(head) + ' ' + name + (rest ? ' ' + words(rest) : '');
    }
  }
  return '';
}

export function terbilang(amount) {
  const n = Math.round(Math.abs(Number(amount) || 0));
  if (n === 0) return 'Nol Rupiah';
  return (Number(amount) < 0 ? 'Minus ' : '') + words(n).replace(/\s+/g, ' ').trim() + ' Rupiah';
}

export function rupiah(n, prefix = 'Rp ') {
  const v = Math.round(Number(n) || 0);
  const s = Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (v < 0 ? '-' : '') + prefix + s;
}

export const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

// "2026-11-24" -> "24/11/2026"
export function dmy(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

// "2026-11-24" -> "24 November 2026"
export function longDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? `${m[3]} ${BULAN[+m[2] - 1]} ${m[1]}` : '';
}

// Tanggal hari ini di zona waktu aplikasi, format YYYY-MM-DD.
export function todayIso(tz = 'Asia/Jakarta') {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
