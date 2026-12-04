import { workflow, node, trigger, sticky, ifElse, expr } from '@n8n/workflow-sdk';

const note = sticky(
  '**CreyativePay - AI pengisi form**\n\n' +
  'Alur: web CreyativePay -> webhook -> cek secret -> LLM Router -> JSON `{reply, mode, fields}`.\n\n' +
  '1. `secret` di node *Cek secret dan susun prompt* harus SAMA dengan `N8N_SECRET` di file `.env` CreyativePay.\n' +
  '2. Urutan model diatur di `CONFIG.models` (node yang sama).\n' +
  '3. Salin *Production URL* webhook ke `N8N_WEBHOOK_URL` di `.env` CreyativePay.\n\n' +
  'AI hanya MENGISI form. Admin tetap mengecek lalu menekan Simpan & Terbitkan di web.',
  [],
  { name: 'Catatan CreyativePay', color: 4, width: 640, height: 260, position: [-80, 0] }
);

const hook = trigger({
  type: 'n8n-nodes-base.webhook',
  version: 2,
  config: {
    name: 'Terima chat dari CreyativePay',
    position: [-48, 448],
    parameters: { httpMethod: 'POST', path: 'creyativepay-ai', responseMode: 'responseNode', options: {} },
  },
});

const PROMPT_CODE = `// ============================================================
// EDIT DI SINI SAJA
// ============================================================
const CONFIG = {
  // Harus SAMA PERSIS dengan N8N_SECRET di .env CreyativePay
  secret: 'GANTI_DENGAN_N8N_SECRET_DI_ENV',
  // Urutan model di LLM Router (pertama = utama, sisanya cadangan)
  models: ['gemini-3.5-flash', 'gemini-3.6-flash', 'claude-pro:haiku'],
  thinkingLevel: 'low',
  maxTokens: 4096,
};

// ---------- jangan ubah di bawah ini ----------
const inp = $input.first().json;
const hdr = inp.headers || {};
const got = String(hdr['x-creyativepay-secret'] || '');
if (!CONFIG.secret || got.length !== CONFIG.secret.length || got !== CONFIG.secret) {
  return [{ json: { auth: false } }];
}
const b = inp.body || {};
const cut = (v, n) => String(v == null ? '' : v).slice(0, n);
const mode = b.mode === 'kwitansi' ? 'kwitansi' : 'invoice';
const msg = cut(b.message, 4000);
const today = cut(b.today, 10);
const current = JSON.stringify(b.current || {}).slice(0, 6000);
const company = JSON.stringify(b.company || {}).slice(0, 1500);
const hist = (Array.isArray(b.history) ? b.history : []).slice(-8)
  .map(h => (h.role === 'assistant' ? 'Asisten' : 'Admin') + ': ' + cut(h.content, 800)).join('\\n');

const system = [
  'Kamu asisten admin keuangan lembaga kursus Creya Edu di aplikasi CreyativePay.',
  'Tugasmu: membaca pesan admin (bahasa santai) lalu mengisi field form INVOICE atau KWITANSI.',
  'Balas HANYA JSON valid, tanpa teks lain, dengan bentuk persis:',
  '{"reply": "...", "mode": "invoice" | "kwitansi", "fields": { ... }}',
  '',
  'ATURAN:',
  '- "reply": 1-3 kalimat bahasa Indonesia santai & ramah, sebut apa saja yang sudah diisi dan apa yang masih kosong/perlu dicek.',
  '- "mode": "kwitansi" jika admin bicara kwitansi/bukti bayar/lunas/sudah transfer; "invoice" jika tagihan/invoice. Jika tidak jelas pakai mode saat ini.',
  '- "fields": HANYA isi field yang disebut atau bisa disimpulkan dengan yakin. Field yang tidak disebut JANGAN dimasukkan (jangan isi string kosong).',
  '- Jangan mengarang data pribadi (no WA, email, alamat, NIK). Kalau tidak disebut, jangan diisi.',
  '- Tanggal format YYYY-MM-DD. "hari ini" = tanggal hari ini yang diberikan. "besok", "minggu depan", "akhir bulan" hitung dari hari ini.',
  '- Angka uang berupa number tanpa titik/Rp. "205rb"=205000, "1,5jt"=1500000, "3.280.000"=3280000.',
  '- Diskon item & diskon tambahan dalam rupiah (number). Kalau admin menyebut persen, hitung rupiahnya.',
  '- Paket "16 sesi x 205rb" => items: [{"desc":"Pembayaran Paket <program>","qty":16,"unit":"sesi","price":205000,"discount":0}] dan package "16 sesi".',
  '',
  'FIELD INVOICE: inv_number, inv_date, due_date, status ("UNPAID"|"PAID"|"PARTIAL"), pay_method, admin_finance,',
  '  bill_to (nama pembayar/orang tua), student_id, student_name, grade (jenjang/kelas), program, curriculum, package, period,',
  '  whatsapp, email, address, npwp, items (array {desc, qty, unit, price, discount}), extra_discount, pph23 (true/false),',
  '  notes (catatan tambahan, string), payment_code.',
  'FIELD KWITANSI: kw_number, kw_date, invoice_ref (nomor invoice, mis. INV/CE/2026/0018), pay_method, created_by,',
  '  amount (number), received_from, student_name, student_id, program_package, period, payment_note.',
  '- Jika admin menyebut nomor invoice untuk kwitansi, isi invoice_ref; sistem akan melengkapi data sisanya dari invoice tersebut.',
].join('\\n');

const user = 'Tanggal hari ini: ' + today + '\\nMode form saat ini: ' + mode +
  '\\nProfil lembaga: ' + company +
  '\\nIsi form saat ini (JSON): ' + current +
  (hist ? '\\n\\nRiwayat chat:\\n' + hist : '') +
  '\\n\\nPesan terbaru admin:\\n' + msg + '\\n\\nBalas JSON sekarang.';

return [{ json: { auth: true, mode, llm: { task: 'creyativepay', system, user, userLite: user, json: true, maxTokens: CONFIG.maxTokens, maxTokensLite: 2048, thinkingLevel: CONFIG.thinkingLevel, models: CONFIG.models } } }];
`;

const buildPrompt = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'Cek secret dan susun prompt', position: [224, 448], parameters: { jsCode: PROMPT_CODE } },
});

const isAuthed = ifElse({
  version: 2.2,
  config: {
    name: 'Secret valid?',
    position: [480, 448],
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' },
        conditions: [{ leftValue: expr('{{ $json.auth }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }],
        combinator: 'and',
      },
    },
  },
});

const reply401 = node({
  type: 'n8n-nodes-base.respondToWebhook',
  version: 1.1,
  config: {
    name: 'Balas 401',
    position: [736, 624],
    parameters: { respondWith: 'json', responseBody: expr("{{ JSON.stringify({ error: 'unauthorized' }) }}"), options: { responseCode: 401 } },
  },
});

const router = node({
  type: 'n8n-nodes-base.executeWorkflow',
  version: 1.2,
  config: {
    name: 'LLM Router - CreyativePay',
    position: [736, 368],
    parameters: {
      workflowId: { __rl: true, value: 'uSkzZyeSf0M6M4BK', mode: 'list', cachedResultName: 'LLM Router - Claude + Gemini' },
      workflowInputs: { mappingMode: 'defineBelow', value: {}, matchingColumns: [], schema: [], attemptToConvertTypes: false, convertFieldsToString: true },
      options: { waitForSubWorkflow: true },
    },
  },
});

const PARSE_CODE = `const r = $input.first().json || {};
const fallbackMode = $('Cek secret dan susun prompt').first().json.mode;
let out = null;
try {
  let t = String(r.text || '').trim().replace(/^\`\`\`(?:json)?/i, '').replace(/\`\`\`$/, '').trim();
  const m = t.match(/\\{[\\s\\S]*\\}/); if (m) t = m[0];
  const j = JSON.parse(t);
  if (j && typeof j === 'object') {
    out = {
      reply: String(j.reply || 'Form sudah aku isi, cek dulu ya sebelum disimpan.').slice(0, 1200),
      mode: j.mode === 'kwitansi' ? 'kwitansi' : (j.mode === 'invoice' ? 'invoice' : fallbackMode),
      fields: (j.fields && typeof j.fields === 'object' && !Array.isArray(j.fields)) ? j.fields : {},
    };
  }
} catch (e) { /* jatuh ke error */ }
if (r.ok && out) return [{ json: { ok: true, ...out, provider: r.provider || '' } }];
return [{ json: { ok: false, error: 'LLM Router gagal', detail: (r.errors || []).slice(0, 3) } }];
`;

const parse = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'Rapikan jawaban AI', position: [992, 368], parameters: { jsCode: PARSE_CODE } },
});

const hasAnswer = ifElse({
  version: 2.2,
  config: {
    name: 'Ada jawaban?',
    position: [1248, 368],
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
        conditions: [{ leftValue: expr('{{ $json.ok }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }],
        combinator: 'and',
      },
    },
  },
});

const reply200 = node({
  type: 'n8n-nodes-base.respondToWebhook',
  version: 1.1,
  config: {
    name: 'Balas 200',
    position: [1504, 288],
    parameters: {
      respondWith: 'json',
      responseBody: expr('{{ JSON.stringify({ reply: $json.reply, mode: $json.mode, fields: $json.fields, provider: $json.provider }) }}'),
      options: { responseCode: 200 },
    },
  },
});

const reply502 = node({
  type: 'n8n-nodes-base.respondToWebhook',
  version: 1.1,
  config: {
    name: 'Balas 502',
    position: [1504, 464],
    parameters: { respondWith: 'json', responseBody: expr("{{ JSON.stringify({ error: 'llm_failed' }) }}"), options: { responseCode: 502 } },
  },
});

export default workflow('creyativepay-ai', 'CreyativePay - AI Pengisi Form')
  .add(note)
  .add(hook)
  .to(buildPrompt)
  .to(isAuthed
    .onTrue(router.to(parse).to(hasAnswer.onTrue(reply200).onFalse(reply502)))
    .onFalse(reply401));
