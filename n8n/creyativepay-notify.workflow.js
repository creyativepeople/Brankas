// Workflow n8n: "CreyativePay - Kirim Notifikasi" (n8n Workflow SDK)
// Menerima event dari CreyativePay (invoice.created, payment.received, document.send), lalu kirim
// WhatsApp (WAHA) + email (SMTP) ke peserta, email ke admin, dan (opsional) buat akun LMS.
// Salinan di repo memakai placeholder secret; secret asli hanya ada di n8n & .env server (N8N_SECRET).
import { workflow, node, trigger, ifElse, expr } from '@n8n/workflow-sdk';

const hook = trigger({
  type: 'n8n-nodes-base.webhook', version: 2.1,
  config: { name: 'Event dari CreyativePay', parameters: { httpMethod: 'POST', path: 'creyativepay-events', responseMode: 'responseNode', options: {} } }
});

const prep = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: { name: 'Cek secret & siapkan pesan', parameters: { mode: 'runOnceForAllItems', jsCode: "\n// ================== CONFIG (edit di sini) ==================\nconst CONFIG = {\n  secret: 'GANTI_DENGAN_N8N_SECRET_DI_ENV', // harus sama dengan N8N_SECRET di .env CreyativePay\n  wahaUrl: 'http://103.127.132.169:3000',\n  wahaSession: 'Nomor_Rimu',\n  emailFrom: 'Creya Edu <creyadigital1@gmail.com>', // harus alamat milik akun SMTP\n  lms: {\n    enabled: false,      // ubah ke true kalau API LMS sudah siap\n    createUrl: '',       // POST, body = data siswa, balasan wajib { username, password }\n    apiKey: '',          // dikirim sebagai header Authorization: Bearer ...\n    loginUrl: 'https://app.creyaedu.com',\n  },\n};\n// ===========================================================\nconst req = $input.first().json;\nconst headers = req.headers || {};\nconst body = req.body || {};\n\n// 1) Cek secret (perbandingan waktu-konstan)\nconst given = String(headers['x-creyativepay-secret'] || '');\nconst want = CONFIG.secret;\nlet diff = given.length ^ want.length;\nfor (let i = 0; i < want.length; i++) diff |= (given.charCodeAt(i) || 0) ^ want.charCodeAt(i);\nif (!want || want.startsWith('GANTI_') || diff !== 0) return [{ json: { authorized: false } }];\n\n// 2) Anti dobel: event yang sudah sukses tidak dikirim ulang\nconst store = $getWorkflowStaticData('global');\nstore.seen = store.seen || {};\nstore.accounts = store.accounts || {};\nconst eventId = String(body.event_id || '').slice(0, 64);\nif (eventId && store.seen[eventId]) {\n  return [{ json: { authorized: true, duplicate: true, result: store.seen[eventId].result } }];\n}\n\nconst r = body.recipient || {};\nconst m = body.messages || {};\nlet waText = String(m.whatsapp || '');\nlet emailText = String((m.email && m.email.text) || '');\nconst emailSubject = String((m.email && m.email.subject) || 'Info pembayaran').slice(0, 200);\n\n// 3) Akun LMS (hanya saat lunas & diminta CreyativePay)\nlet account = null;\nif (body.account && body.account.create) {\n  const st = body.account.student || {};\n  let akunText;\n  const prev = eventId ? store.accounts[eventId] : null;\n  if (prev) {\n    // retry: akun sudah dibuat sebelumnya, jangan buat dobel\n    account = { status: 'CREATED', username: prev.username, note: '' };\n    akunText = '🔐 Akun belajar kamu sudah aktif.\\nLogin: ' + CONFIG.lms.loginUrl + '\\nUsername: ' + prev.username + '\\nLupa password? Balas pesan ini, admin bantu reset.';\n  } else if (CONFIG.lms.enabled && CONFIG.lms.createUrl) {\n    try {\n      const res = await this.helpers.httpRequest({\n        method: 'POST', url: CONFIG.lms.createUrl, json: true, timeout: 20000,\n        headers: CONFIG.lms.apiKey ? { Authorization: 'Bearer ' + CONFIG.lms.apiKey } : {},\n        body: st,\n      });\n      if (!res || !res.username) throw new Error('balasan LMS tidak berisi username');\n      const username = String(res.username).slice(0, 120);\n      if (eventId) store.accounts[eventId] = { username, at: Date.now() };\n      account = { status: 'CREATED', username, note: '' };\n      akunText = '🔐 Akun belajar kamu:\\nLogin: ' + CONFIG.lms.loginUrl + '\\nUsername: ' + username +\n        '\\nPassword: ' + (res.password ? String(res.password) : '(dikirim admin terpisah)') +\n        '\\nSegera ganti password setelah login pertama ya.';\n    } catch (e) {\n      account = { status: 'FAILED', username: '', note: 'Gagal buat akun LMS: ' + String(e.message || e).slice(0, 200) };\n      akunText = '🔐 Info akun belajar akan dikirim admin maksimal 1x24 jam.';\n    }\n  } else {\n    account = { status: 'MANUAL', username: '', note: 'LMS belum disambung ke n8n. Buat akun manual.' };\n    akunText = '🔐 Info akun belajar akan dikirim admin maksimal 1x24 jam.';\n  }\n  waText = waText.split('{{AKUN}}').join(akunText);\n  emailText = emailText.split('{{AKUN}}').join(akunText.replace(/[\\u{1F300}-\\u{1FAFF}]/gu, '').trim());\n}\nwaText = waText.split('{{AKUN}}').join('');\nemailText = emailText.split('{{AKUN}}').join('');\n\nconst waDigits = String(r.whatsapp || '').replace(/\\D/g, '');\nconst chatId = /^62\\d{8,13}$/.test(waDigits) ? waDigits + '@c.us' : '';\nconst okEmail = (v) => /^[^\\s@<>\"]{1,64}@[^\\s@<>\"]{1,190}\\.[a-z]{2,}$/i.test(String(v || ''));\nconst toEmail = okEmail(r.email) ? String(r.email) : '';\nconst admin = body.admin_message || null;\nconst adminEmail = admin && okEmail(body.admin_email) ? String(body.admin_email) : '';\n\nreturn [{ json: {\n  authorized: true, duplicate: false, event_id: eventId,\n  wahaUrl: CONFIG.wahaUrl, wahaSession: CONFIG.wahaSession, emailFrom: CONFIG.emailFrom,\n  chatId, waText: waText.slice(0, 4000),\n  toEmail: CONFIG.emailFrom ? toEmail : '', emailSubject, emailText: emailText.slice(0, 20000),\n  adminEmail: CONFIG.emailFrom ? adminEmail : '',\n  adminSubject: admin ? String(admin.subject || '').slice(0, 200) : '',\n  adminText: admin ? String(admin.text || '').slice(0, 20000) : '',\n  account,\n} }];\n" } }
});

const ifAuth = ifElse({ version: 2.2, config: { name: 'Secret valid?', parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ id: 'auth', leftValue: expr("{{ $json.authorized }}"), rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } });
const ifNew = ifElse({ version: 2.2, config: { name: 'Event baru?', parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ id: 'dup', leftValue: expr("{{ $json.duplicate }}"), rightValue: '', operator: { type: 'boolean', operation: 'false', singleValue: true } }], combinator: 'and' } } } });
const ifWa = ifElse({ version: 2.2, config: { name: 'Ada nomor WA?', parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ id: 'wa', leftValue: expr("{{ $('Cek secret & siapkan pesan').first().json.chatId }}"), rightValue: '', operator: { type: 'string', operation: 'notEmpty', singleValue: true } }], combinator: 'and' } } } });

const sendWa = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: {
    name: 'Kirim WhatsApp (WAHA)', onError: 'continueRegularOutput',
    parameters: {
      method: 'POST',
      url: expr("{{ $('Cek secret & siapkan pesan').first().json.wahaUrl }}/api/sendText"),
      authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendBody: true, specifyBody: 'json',
      jsonBody: expr("{{ JSON.stringify({ session: $('Cek secret & siapkan pesan').first().json.wahaSession, chatId: $('Cek secret & siapkan pesan').first().json.chatId, text: $('Cek secret & siapkan pesan').first().json.waText }) }}"),
      options: { timeout: 20000, response: { response: { fullResponse: true, neverError: true } } }
    },
    credentials: { httpHeaderAuth: { id: 'WahaAleCreyaEdu1', name: 'WAHA API Key (Ale-CreyaEdu)' } }
  }
});

const ifEmail = ifElse({ version: 2.2, config: { name: 'Ada email peserta?', parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ id: 'em', leftValue: expr("{{ $('Cek secret & siapkan pesan').first().json.toEmail }}"), rightValue: '', operator: { type: 'string', operation: 'notEmpty', singleValue: true } }], combinator: 'and' } } } });
const sendEmail = node({
  type: 'n8n-nodes-base.emailSend', version: 2.1,
  config: {
    name: "Kirim email ke peserta", onError: 'continueRegularOutput',
    parameters: {
      resource: 'email', operation: 'send',
      fromEmail: expr("{{ $('Cek secret & siapkan pesan').first().json.emailFrom }}"), toEmail: expr("{{ $('Cek secret & siapkan pesan').first().json.toEmail }}"),
      subject: expr("{{ $('Cek secret & siapkan pesan').first().json.emailSubject }}"), emailFormat: 'text', text: expr("{{ $('Cek secret & siapkan pesan').first().json.emailText }}"),
      options: { appendAttribution: false }
    },
    credentials: { smtp: { id: 'lwVjatU3MYWakSOl', name: 'SMTP Account - creyadigital1' } }
  }
});

const ifAdmin = ifElse({ version: 2.2, config: { name: 'Perlu email admin?', parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ id: 'ad', leftValue: expr("{{ $('Cek secret & siapkan pesan').first().json.adminEmail }}"), rightValue: '', operator: { type: 'string', operation: 'notEmpty', singleValue: true } }], combinator: 'and' } } } });
const sendAdmin = node({
  type: 'n8n-nodes-base.emailSend', version: 2.1,
  config: {
    name: "Kirim email ke admin", onError: 'continueRegularOutput',
    parameters: {
      resource: 'email', operation: 'send',
      fromEmail: expr("{{ $('Cek secret & siapkan pesan').first().json.emailFrom }}"), toEmail: expr("{{ $('Cek secret & siapkan pesan').first().json.adminEmail }}"),
      subject: expr("{{ $('Cek secret & siapkan pesan').first().json.adminSubject }}"), emailFormat: 'text', text: expr("{{ $('Cek secret & siapkan pesan').first().json.adminText }}"),
      options: { appendAttribution: false }
    },
    credentials: { smtp: { id: 'lwVjatU3MYWakSOl', name: 'SMTP Account - creyadigital1' } }
  }
});

const finalize = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: { name: 'Rapikan hasil', parameters: { mode: 'runOnceForAllItems', jsCode: "\nconst p = $('Cek secret & siapkan pesan').first().json;\nfunction channel(nodeName, attempted, okFn) {\n  if (!attempted) return 'skipped';\n  let ran = false;\n  try { ran = $(nodeName).isExecuted; } catch (e) { ran = false; }\n  if (!ran) return 'failed';\n  const j = $(nodeName).first().json || {};\n  if (j.error) return 'failed';\n  return okFn(j) ? 'sent' : 'failed';\n}\nconst whatsapp = channel('Kirim WhatsApp (WAHA)', Boolean(p.chatId), (j) => !j.statusCode || (j.statusCode >= 200 && j.statusCode < 300));\nconst email = channel('Kirim email ke peserta', Boolean(p.toEmail), (j) => !Array.isArray(j.rejected) || j.rejected.length === 0);\nconst admin_email = channel('Kirim email ke admin', Boolean(p.adminEmail), () => true);\n\nconst tried = [whatsapp, email].filter((s) => s !== 'skipped');\nconst ok = tried.length === 0 || tried.some((s) => s === 'sent');\n// Hasil untuk CreyativePay: TANPA password.\nconst result = { ok, whatsapp, email, admin_email };\nif (p.account) result.account = { status: p.account.status, username: p.account.username || '', note: p.account.note || '' };\nif (!ok) result.error = 'WhatsApp dan email sama-sama gagal terkirim.';\n\nif (ok && p.event_id) {\n  const store = $getWorkflowStaticData('global');\n  store.seen = store.seen || {};\n  store.seen[p.event_id] = { at: Date.now(), result };\n  const cutoff = Date.now() - 14 * 86400e3;\n  for (const k of Object.keys(store.seen)) if (store.seen[k].at < cutoff) delete store.seen[k];\n  for (const k of Object.keys(store.accounts || {})) if (store.accounts[k].at < cutoff) delete store.accounts[k];\n}\nreturn [{ json: { result } }];\n" } }
});

const respondOk = node({
  type: 'n8n-nodes-base.respondToWebhook', version: 1.5,
  config: { name: "Balas hasil", parameters: { respondWith: 'json', responseBody: expr("{{ JSON.stringify($json.result) }}"), options: { responseCode: 200 } } }
});
const respondDup = node({
  type: 'n8n-nodes-base.respondToWebhook', version: 1.5,
  config: { name: "Balas (sudah pernah dikirim)", parameters: { respondWith: 'json', responseBody: expr("{{ JSON.stringify($json.result) }}"), options: { responseCode: 200 } } }
});
const respond401 = node({
  type: 'n8n-nodes-base.respondToWebhook', version: 1.5,
  config: { name: "Tolak (401)", parameters: { respondWith: 'json', responseBody: "{\"ok\":false,\"error\":\"unauthorized\"}", options: { responseCode: 401 } } }
});

export default workflow('creyativepay-notify', 'CreyativePay - Kirim Notifikasi')
  .add(hook)
  .to(prep)
  .to(ifAuth
    .onTrue(ifNew
      .onTrue(ifWa.onTrue(sendWa.to(ifEmail)).onFalse(ifEmail))
      .onFalse(respondDup))
    .onFalse(respond401))
  .add(ifEmail.onTrue(sendEmail.to(ifAdmin)).onFalse(ifAdmin))
  .add(ifAdmin.onTrue(sendAdmin.to(finalize)).onFalse(finalize))
  .add(finalize)
  .to(respondOk);
