// Transforma um backup diário (KV: backup/AAAA-MM-DD.json) em SQL para o D1.
//
// PRIMEIRO recurso não é este script, é o Time Travel do D1 (volta o banco a qualquer minuto dos
// últimos 7 dias no plano gratuito, 30 no pago):
//   wrangler d1 time-travel restore timer-sessoes --timestamp=2027-01-05T12:00:00Z -c wrangler.api.jsonc
// Este aqui é para banco perdido ou data mais antiga que isso:
//   wrangler kv key get "backup/2027-01-05.json" --binding BACKUP_KV --remote --text -c wrangler.api.jsonc > dump.json
//   node migrations/restaurar.mjs dump.json > restaura.sql
//   (banco novo: rode antes o schema.sql)
//   wrangler d1 execute timer-sessoes --remote --file restaura.sql -c wrangler.api.jsonc
//
// Sessão que já está no banco fica como está. Configurações do backup substituem as do banco, mas o
// aparelho que tiver carimbo maior reenvia a dele em seguida. O Whoop não vem no backup: reconectar.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const TETO = 60000; // o D1 recusa comando acima de 100.000 bytes, e `segments` sozinho já passa disso
const q = (v) => v == null ? 'NULL' : typeof v === 'number' ? String(v) : "'" + String(v).replace(/'/g, "''") + "'";

// parte o texto em pedaços de até TETO bytes sem cortar um caractere no meio
export function pedacos(txt, teto = TETO) {
  const out = []; let cur = '', n = 0;
  for (const ch of txt) {
    const b = Buffer.byteLength(ch) + (ch === "'" ? 1 : 0);
    if (n + b > teto) { out.push(cur); cur = ''; n = 0; }
    cur += ch; n += b;
  }
  out.push(cur);
  return out;
}

export function dumpParaSql(d, agora = Date.now()) {
  const L = [];
  for (const s of d.sessions || []) L.push(`INSERT OR IGNORE INTO sessions (uid, date, category, subcategory, duration_ms, started_at, created_at) VALUES (${[s.uid, s.date, s.category, s.subcategory, s.duration_ms, s.started_at, agora].map(q).join(', ')});`);
  for (const c of d.categories || []) L.push(`INSERT OR REPLACE INTO categories (uid, name, position) VALUES (${[c.uid, c.name, c.position].map(q).join(', ')});`);
  for (const s of d.settings || []) {
    const [p0, ...resto] = s.value == null ? [null] : pedacos(String(s.value));
    // updated_at = agora: é por ele que os aparelhos percebem que há o que puxar
    L.push(`INSERT OR REPLACE INTO settings (uid, key, value, stamp, updated_at) VALUES (${[s.uid, s.key, p0, s.stamp || 0, agora].map(q).join(', ')});`);
    for (const p of resto) L.push(`UPDATE settings SET value = value || ${q(p)} WHERE uid = ${q(s.uid)} AND key = ${q(s.key)};`);
  }
  return L;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) { console.error('uso: node migrations/restaurar.mjs dump.json > restaura.sql'); process.exit(1); }
  const d = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  process.stdout.write(dumpParaSql(d).join('\n') + '\n');
  console.error(`${(d.sessions || []).length} sessões, ${(d.settings || []).length} configurações, backup de ${new Date(d.at || 0).toISOString()}`);
}
