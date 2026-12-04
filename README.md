# CreyativePay

Pembuat **Invoice** & **Kwitansi** Creya Edu: satu form dengan tab "Mau bikin apa?", Asisten AI yang mengisi form dari chat, dashboard revenue, riwayat, dan export rekap bulanan ke Excel. Semua data tersimpan otomatis di SQLite.

## Fitur
- **Satu form, dua dokumen**: tab Invoice / Kwitansi. Nomor dokumen & ID siswa dibuat otomatis berurutan.
- **Asisten AI** (n8n + LLM Router): ketik santai, misalnya *"invoice buat Budi, les privat matematika 8 sesi 150rb, jatuh tempo minggu depan"*. Field langsung terisi dan disorot hijau. AI hanya mengisi; admin tetap menekan Terbitkan.
- **Memori siswa**: ketik nama siswa lama, kontaknya terisi dari arsip.
- **Kwitansi dari invoice**: pilih invoice, data terisi, dan status invoice otomatis jadi *Dibayar sebagian* atau *Lunas*.
- **Dashboard**: jumlah invoice & kwitansi, revenue bulan ini (= total kwitansi), tagihan belum dibayar, tagihan lewat jatuh tempo, dan grafik 12 bulan.
- **Export**: Excel (.xlsx) berisi sheet Ringkasan, Invoice, Kwitansi, dan Per Program, lengkap dengan total & filter. Ada juga CSV ramah Excel Indonesia.
- **Cetak / PDF A4**: layout meniru dokumen resmi Creya Edu. File PDF otomatis diberi nama `Invoice_Pembayaran_Paket_a.n_<Nama>`.
- Tema glassmorphism ala macOS, responsif (di HP navigasinya jadi dock), tooltip di setiap istilah sulit, tombol **Panduan** yang membuka pop-up.

## Keamanan
- Login dengan password ter-hash (scrypt) dan rate limit login (8 kali percobaan per 15 menit).
- Sesi memakai cookie `HttpOnly` + `SameSite=Strict` (+ `Secure`/`__Host-` di HTTPS). Token CSRF wajib dikirim, dan Origin dicek.
- CSP ketat (tanpa inline script/style), `X-Frame-Options`, `nosniff`, HSTS.
- Semua input divalidasi dengan whitelist di server, termasuk hasil AI. Output di-escape sehingga XSS tidak bisa masuk ke tampilan maupun PDF.
- Upload gambar dicek berdasarkan isi file (PNG/JPG/WEBP saja, maksimal 1 MB).
- Export CSV kebal formula injection.
- Dokumen tidak bisa dihapus, hanya **dibatalkan**, dan setiap aksi tercatat di tabel `audit_log`.
- Rekening bank, tanda tangan, dan stempel **tidak ada di kode**. Semua diisi lewat menu Pengaturan dan disimpan di database server.
- Secret n8n hanya ada di `.env` server dan tidak pernah dikirim ke browser.

## Deploy ke VPS (pay.rimu.my.id)
Syarat: Docker + Docker Compose, dan DNS `pay.rimu.my.id` (A record) mengarah ke IP VPS.

```bash
git clone https://github.com/creyativepeople/brankas.git creyativepay && cd creyativepay
cp .env.example .env && nano .env      # isi ADMIN_PASSWORD, N8N_SECRET, APP_ORIGIN
mkdir -p data && sudo chown 1000:1000 data
docker compose up -d --build
```

Lalu pasang HTTPS dengan **Caddy** (paling gampang, sertifikat otomatis):
```bash
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile && sudo systemctl reload caddy
```
Atau pakai Nginx + certbot (lihat `deploy/nginx.conf`).

Setelah login pertama:
1. Hapus `ADMIN_PASSWORD` dari `.env` (user sudah tersimpan di database).
2. Buka **Pengaturan**: isi rekening, penandatangan, lalu unggah tanda tangan & stempel (PNG transparan).

Jalankan tanpa Docker (Node 22.13+):
```bash
npm ci && npm start
```

## AI (n8n)
Workflow **"CreyativePay - AI Pengisi Form"** ada di n8n (`n8n.creyaedu.com`) dan memakai workflow **LLM Router - Claude + Gemini** sebagai otaknya.
- Webhook: `https://n8n.creyaedu.com/webhook/creyativepay-ai`
- Header `X-CreyativePay-Secret` harus sama dengan `secret` di node *Cek secret dan susun prompt*.
- Salinan kode workflow ada di `n8n/creyativepay-ai.workflow.js`. Secret di salinan itu sengaja diganti placeholder.

## Data & backup
- Database: `data/creyativepay.sqlite`. Backup bisa dari menu **Pengaturan → Unduh backup database**, atau cukup salin folder `data/`.
- Revenue = jumlah kwitansi yang tidak dibatalkan, dihitung berdasarkan **tanggal kwitansi**.

## Tes
```bash
npm test
```
