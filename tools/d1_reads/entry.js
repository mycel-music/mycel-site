/* Measuring only: the site as it is, with its database wrapped so that every query's rows read (D1's meta.rows_read)
   are added up. GET /__rows returns what was read since the last call, per query, and starts again. */
import site from '../../worker/index.js';

let log = [], refuse = false;   // GET /__refuse?on=1: every query fails as D1 does past the free plan's daily reads
const no = () => { throw new Error('D1_ERROR: Exceeded maximum daily rows read (free plan)'); };
const norm = sql => sql.replace(/\s+/g, ' ').trim();
const note = (req, sql, meta, n) => log.push({ req, sql: norm(sql), read: meta?.rows_read ?? null, written: meta?.rows_written ?? 0, rows: n });

function wrapStmt(st, sql, req) {
  return {
    __st: st, __sql: sql,
    bind: (...a) => wrapStmt(st.bind(...a), sql, req),
    async all() { if (refuse) no(); const r = await st.all(); note(req, sql, r.meta, r.results.length); return r; },
    async run() { if (refuse) no(); const r = await st.run(); note(req, sql, r.meta, r.results?.length || 0); return r; },
    async first(col) { if (refuse) no(); const r = await st.all(); note(req, sql, r.meta, r.results.length); const row = r.results[0] ?? null; return col ? (row ? row[col] : null) : row; },
    async raw(o) { if (refuse) no(); const r = await st.all(); note(req, sql, r.meta, r.results.length); const rows = r.results.map(x => Object.values(x));
      return o && o.columnNames ? [Object.keys(r.results[0] || {}), ...rows] : rows; },
  };
}
function wrapDb(db, req) {
  return {
    prepare: sql => wrapStmt(db.prepare(sql), sql, req),
    async batch(list) { if (refuse) no(); const out = await db.batch(list.map(s => s.__st)); out.forEach((r, i) => note(req, list[i].__sql, r.meta, r.results?.length || 0)); return out; },
    exec: sql => db.exec(sql), dump: () => db.dump(), withSession: (...a) => db.withSession(...a),
  };
}
const envOf = (env, req) => ({ ...env, DB: wrapDb(env.DB, req) });

export default {
  async fetch(req, env, ex) {
    if (new URL(req.url).pathname === '/__refuse') { refuse = new URL(req.url).searchParams.get('on') === '1'; return new Response('ok'); }
    if (new URL(req.url).pathname === '/__rows') { const out = log; log = []; return Response.json(out); }
    const u = new URL(req.url); return site.fetch(req, envOf(env, req.method + ' ' + u.pathname + u.search), ex);
  },
};
