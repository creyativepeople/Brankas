// Pengganti `node:sqlite` untuk demo browser: API DatabaseSync di atas sql.js (SQLite yang sama, versi JS).
const norm = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

class Stmt {
  constructor(db, sql) { this.db = db; this.sql = sql; }
  _each(params, cb) {
    const st = this.db._raw.prepare(this.sql);
    try {
      st.bind(params.map(norm));
      while (st.step()) if (cb(st.getAsObject()) === false) break;
    } finally { st.free(); }
  }
  run(...p) {
    this.db._raw.run(this.sql, p.map(norm));
    const r = this.db._raw.exec('SELECT changes() AS c, last_insert_rowid() AS id')[0].values[0];
    this.db._dirty = true;
    return { changes: r[0], lastInsertRowid: r[1] };
  }
  get(...p) { let out; this._each(p, (row) => { out = row; return false; }); return out; }
  all(...p) { const out = []; this._each(p, (row) => { out.push(row); }); return out; }
}

export class DatabaseSync {
  constructor() {
    const SQL = globalThis.__SQL;
    let bytes = null;
    try {
      const b64 = localStorage.getItem('cpay-demo-db-v2');
      if (b64) bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    } catch { /* storage tidak tersedia */ }
    this._raw = new SQL.Database(bytes || undefined);
    this.restored = Boolean(bytes);
    this._dirty = false;
  }
  exec(sql) { this._raw.exec(sql.replace(/PRAGMA journal_mode = WAL;|PRAGMA busy_timeout = \d+;/g, '').replace(/BEGIN IMMEDIATE/g, 'BEGIN')); }
  prepare(sql) { return new Stmt(this, sql); }
  persist() {
    if (!this._dirty) return;
    this._dirty = false;
    try {
      const u8 = this._raw.export();
      let s = '';
      for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
      localStorage.setItem('cpay-demo-db-v2', btoa(s));
    } catch { /* penuh / tidak tersedia: demo tetap jalan di memori */ }
  }
}
