// Simulasi Asisten AI untuk demo: aturan sederhana yang mengeluarkan JSON {reply, mode, fields}
// dengan bentuk yang sama seperti workflow n8n + LLM Router. Versi live memakai LLM sungguhan.
const SUBJECTS = ['matematika', 'fisika', 'kimia', 'biologi', 'ipa', 'ips', 'bahasa inggris', 'english', 'bahasa indonesia',
  'coding', 'calistung', 'utbk', 'tka', 'akuntansi', 'ekonomi', 'mengaji', 'piano', 'gambar'];
const cap = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());

export function parseMoney(raw) {
  let s = String(raw).toLowerCase().replace(/rp\.?\s*/g, '').trim();
  const mult = /(jt|juta)$/.test(s) ? 1e6 : /(rb|ribu|k)$/.test(s) ? 1e3 : 1;
  s = s.replace(/(jt|juta|rb|ribu|k)$/, '').trim();
  if (mult > 1) s = s.replace(',', '.');
  else s = s.replace(/[.,](?=\d{3}\b)/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * mult) : 0;
}
const MONEY = String.raw`(?:rp\.?\s*)?\d+(?:[.,]\d+)*\s*(?:jt|juta|rb|ribu|k)?\b`;
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

function findName(msg) {
  const m = /(?:buat|untuk|utk|atas nama|a\.?n\.?|siswa|murid|dari)\s+((?:[A-Z][a-z']+)(?:\s+[A-Z][a-z']+){0,3})/.exec(msg)
    || /^((?:[A-Z][a-z']+)(?:\s+[A-Z][a-z']+){0,2})\s+(?:udah|sudah|baru|bayar|transfer|lunas)/.exec(msg);
  if (!m) return '';
  return m[1].replace(/\s+(Les|Kelas|Paket|Invoice|Kwitansi|Bayar|Sudah|Udah)\b.*$/, '').trim();
}

export function simulateAi(message, currentMode, today, docs) {
  const msg = message.trim();
  const low = msg.toLowerCase();
  const filled = [];
  const f = {};
  let mode = /kwitansi|kuitansi|bukti bayar|receipt|lunas|udah (bayar|transfer)|sudah (bayar|transfer)|\bdp\b|cicil/.test(low) ? 'kwitansi'
    : /invoice|tagihan|nagih|tagih/.test(low) ? 'invoice' : currentMode;

  const name = findName(msg);
  const invRef = /\b(INV\/[A-Z0-9/-]+)/i.exec(msg);
  if (invRef) mode = 'kwitansi';

  const pay = /\bqris\b/.test(low) ? 'QRIS' : /tunai|cash/.test(low) ? 'Tunai' : /transfer|tf\b|bca|bri|bni|mandiri/.test(low) ? 'Transfer Bank' : '';
  if (pay) { f.pay_method = pay; filled.push('metode bayar'); }

  if (mode === 'invoice') {
    if (name) { f.student_name = name; filled.push('nama siswa'); }
    const parent = /(?:ortu|orang tua|wali|ibu|bapak|pak|bu)\s+((?:[A-Z][a-z']+)(?:\s+[A-Z][a-z']+){0,2})/.exec(msg);
    if (parent) {
      let who = parent[1];
      const t = /^(Ibu|Bu|Bapak|Pak)\s+/.exec(who);
      const title = t ? t[1] : (/\b(ibu|bu)\s+$/i.test(parent[0].slice(0, -who.length)) ? 'Ibu' : /\b(bapak|pak)\s+$/i.test(parent[0].slice(0, -who.length)) ? 'Bapak' : '');
      if (t) who = who.slice(t[0].length);
      f.bill_to = (title ? (/^(Ibu|Bu)$/.test(title) ? 'Ibu ' : 'Bapak ') : '') + who;
      filled.push('nama pembayar');
    }
    const subj = SUBJECTS.find((s) => low.includes(s));
    const kind = /privat/.test(low) ? 'Les Privat' : /kelas|grup|group/.test(low) ? 'Kelas' : /bimbel/.test(low) ? 'Bimbel' : 'Les';
    if (subj) { f.program = `${kind} ${subj === 'utbk' || subj === 'tka' || subj === 'ipa' || subj === 'ips' ? subj.toUpperCase() : cap(subj)}`; filled.push('program'); }
    const grade = /\b(sd|smp|sma|smk|tk)\b\s*(?:kelas\s*)?(\d{1,2})?/i.exec(msg) || /kelas\s*(\d{1,2})/i.exec(msg);
    if (grade) { f.grade = grade[0].replace(/\s+/g, ' ').toUpperCase().replace('KELAS', 'Kelas'); filled.push('jenjang'); }
    const pkg = new RegExp(String.raw`(\d+)\s*(sesi|pertemuan|bulan|jam|kali)\s*(?:x|@|×|\*|dengan harga|harga|seharga)?\s*(${MONEY})`, 'i').exec(msg)
      || new RegExp(String.raw`(${MONEY})\s*(?:x|×|\*)\s*(\d+)\s*(sesi|pertemuan|bulan|jam|kali)`, 'i').exec(msg);
    if (pkg) {
      const [qty, unit, price] = /^\d+$/.test(pkg[1]) && pkg[3] ? [Number(pkg[1]), pkg[2], parseMoney(pkg[3])] : [Number(pkg[2]), pkg[3], parseMoney(pkg[1])];
      let discount = 0;
      const pct = /diskon\s*(\d{1,2})\s*%/i.exec(msg);
      const flat = new RegExp(String.raw`(?:diskon|potongan)\s*(${MONEY})(?!\s*%)`, 'i').exec(msg);
      if (pct) discount = Math.round(qty * price * Number(pct[1]) / 100);
      else if (flat) discount = parseMoney(flat[1]);
      f.items = [{ desc: `Pembayaran Paket ${f.program || 'Belajar'}`, qty, unit: unit.toLowerCase(), price, discount }];
      f.package = `${qty} ${unit.toLowerCase()}`;
      filled.push('rincian paket' + (discount ? ' + diskon' : ''));
    }
    if (/pph/.test(low)) { f.pph23 = true; filled.push('PPh 23'); }
    const due = /besok/.test(low) ? addDays(today, 1) : /minggu depan|seminggu/.test(low) ? addDays(today, 7)
      : /(\d+)\s*hari/.exec(low) ? addDays(today, Number(/(\d+)\s*hari/.exec(low)[1]))
        : /akhir bulan/.test(low) ? new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7), 0)).toISOString().slice(0, 10) : '';
    if (due && /tempo|deadline|bayar (sebelum|paling lambat)|due/.test(low)) { f.due_date = due; filled.push('jatuh tempo'); }
    const wa = /(?:\+?62|0)8[\d\s-]{7,14}\d/.exec(msg);
    if (wa) { f.whatsapp = wa[0].replace(/\s+/g, ''); filled.push('WhatsApp'); }
    const em = /[\w.+-]+@[\w-]+\.[\w.]+/.exec(msg);
    if (em) { f.email = em[0]; filled.push('email'); }
  } else {
    if (invRef) { f.invoice_ref = invRef[1].toUpperCase(); filled.push('nomor invoice'); }
    if (name) { f.student_name = name; filled.push('nama siswa'); }
    if (!invRef && name) {
      const open = docs.openInvoices().find((d) => d.student_name.toLowerCase() === name.toLowerCase());
      if (open) { f.invoice_ref = open.number; filled.push(`invoice ${open.number} yang belum lunas`); }
    }
    const amt = new RegExp(String.raw`(?:bayar|transfer|tf|dp|sebesar|senilai|nominal|cicil(?:an)?)\s*(${MONEY})`, 'i').exec(msg);
    if (amt) { f.amount = parseMoney(amt[1]); filled.push('jumlah bayar'); }
    if (/\bdp\b|cicil|tahap/.test(low)) f.payment_note = 'Pembayaran sebagian (DP/cicilan)';
  }

  const missing = mode === 'invoice'
    ? [!f.student_name && 'nama siswa', !f.items && 'rincian paket & harga'].filter(Boolean)
    : [!f.student_name && !f.invoice_ref && 'nama siswa atau nomor invoice'].filter(Boolean);
  const label = mode === 'invoice' ? 'invoice' : 'kwitansi';
  const reply = filled.length
    ? `Siap! Form ${label} sudah aku isi: ${filled.join(', ')}.` + (missing.length ? ` Yang masih kosong: ${missing.join(', ')}.` : ' Cek sebentar, lalu tekan Simpan & Terbitkan ya.')
    : `Hmm, aku belum nangkap datanya. Coba tulis misalnya: "invoice buat Budi Santoso, les privat matematika SMP 8 sesi 150rb, jatuh tempo minggu depan".`;
  return { reply: reply + '\n\n(Mode demo: ini AI simulasi. Versi live pakai LLM Router di n8n, jadi jauh lebih pintar memahami bahasa bebas.)', mode, fields: f };
}
