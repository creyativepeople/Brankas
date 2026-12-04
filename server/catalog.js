// Katalog program & harga (dipakai form pendaftaran publik).
import { db, nowIso } from './db.js';

export class CatalogError extends Error { constructor(m, status = 400) { super(m); this.status = status; } }

const str = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

function rowOut(r) {
  return r && { id: r.id, program: r.program, package: r.package, qty: r.qty, unit: r.unit, price: r.price, total: Math.round(r.qty * r.price), description: r.description, active: !!r.active, sort: r.sort };
}

export function listCatalog({ activeOnly = false } = {}) {
  return db.prepare(`SELECT * FROM catalog ${activeOnly ? 'WHERE active = 1' : ''} ORDER BY sort, program, id`).all().map(rowOut);
}

export function getCatalogItem(id) { return rowOut(db.prepare('SELECT * FROM catalog WHERE id = ?').get(Number(id) || 0)); }

function clean(input) {
  const o = input && typeof input === 'object' ? input : {};
  const program = str(o.program, 160);
  const qty = Number(o.qty);
  const price = Math.round(Number(String(o.price ?? '').replace(/[^\d]/g, '')));
  if (!program) throw new CatalogError('Nama program wajib diisi.');
  if (!Number.isFinite(qty) || qty <= 0 || qty > 1000) throw new CatalogError('Jumlah (qty) harus 1-1000.');
  if (!Number.isFinite(price) || price <= 0 || price > 1e10) throw new CatalogError('Harga harus lebih dari 0.');
  return {
    program, package: str(o.package, 80), qty: Math.round(qty * 100) / 100, unit: str(o.unit, 20) || 'sesi',
    price, description: str(o.description, 300), active: o.active === false ? 0 : 1, sort: Number.isInteger(Number(o.sort)) ? Number(o.sort) : 0,
  };
}

export function saveCatalogItem(input, id = 0) {
  const c = clean(input);
  const now = nowIso();
  if (id) {
    const r = db.prepare('UPDATE catalog SET program=?, package=?, qty=?, unit=?, price=?, description=?, active=?, sort=?, updated_at=? WHERE id=?')
      .run(c.program, c.package, c.qty, c.unit, c.price, c.description, c.active, c.sort, now, id);
    if (!r.changes) throw new CatalogError('Item katalog tidak ditemukan.', 404);
    return getCatalogItem(id);
  }
  if (db.prepare('SELECT COUNT(*) AS n FROM catalog').get().n >= 200) throw new CatalogError('Katalog maksimal 200 item.');
  const r = db.prepare('INSERT INTO catalog (program, package, qty, unit, price, description, active, sort, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(c.program, c.package, c.qty, c.unit, c.price, c.description, c.active, c.sort, now, now);
  return getCatalogItem(Number(r.lastInsertRowid));
}

export function deleteCatalogItem(id) {
  // Pendaftaran menyimpan salinan harga, jadi item aman dihapus.
  const r = db.prepare('DELETE FROM catalog WHERE id = ?').run(Number(id) || 0);
  if (!r.changes) throw new CatalogError('Item katalog tidak ditemukan.', 404);
}
