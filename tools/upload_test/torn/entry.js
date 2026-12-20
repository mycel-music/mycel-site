/* For torn.mjs: the site as it is, except that a request with the header x-torn gets a database whose every call never
   settles, and is answered at once while the site's own work for it still waits. That is what Cloudflare leaves behind
   when a visitor leaves during a Worker's first request: a promise of an ended request, which can never settle. */
import site from '../../../worker/index.js';

const never = () => new Promise(() => {});
const stuck = { prepare: () => { const st = { bind: () => st, all: never, run: never, first: never, raw: never }; return st; }, batch: never, exec: never };

export default {
  fetch(req, env, ex) {
    if (!req.headers.get('x-torn')) return site.fetch(req, env, ex);
    site.fetch(req, { ...env, DB: stuck }, { waitUntil() {}, passThroughOnException() {} }).catch(() => {});
    return new Response('left early', { status: 499 });
  },
};
