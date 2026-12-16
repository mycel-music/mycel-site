/* A stand-in for SumUp on this computer, beside paypal.mjs: checkouts, its payment page, its call to the site
   (/shop/sumup) and the fee of a payment. The worker uses it only through SUMUP_STANDIN, which takes no other address than
   127.0.0.1 and never for real money. It proves the site's own code, not SumUp's answers: the sandbox is a step by hand.
   say: what SumUp answers about the next payments. 'ok', 'amount' (a cent short), 'currency', 'merchant' (somebody else's),
   'reference' (another order's), 'failed' (no successful transaction). hook: whether it calls the site after a payment.
   down: it does not answer. fee: null while SumUp has not worked it out */
import http from 'node:http';
export async function startSumup(port) {
  const KEY = 'stand-in-key', CODE = 'MTEST123', url = `http://127.0.0.1:${port}`;
  const su = { checkouts: {}, say: 'ok', hook: true, down: false, fee: undefined, asked: 0, KEY, CODE, vars: { SUMUP_SANDBOX_API_KEY: KEY, SUMUP_SANDBOX_MERCHANT_CODE: CODE, SUMUP_STANDIN: url } };
  const ids = () => Object.keys(su.checkouts); su.last = () => su.checkouts[ids().at(-1)];
  su.call = (o, id = o.id) => fetch(o.hook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event_type: 'CHECKOUT_STATUS_CHANGED', id }) });
  su.pay = async o => { o.status = 'PAID'; if (su.hook) await su.call(o).catch(() => {}); };
  const server = http.createServer((q, r) => {
    let b = ''; q.on('data', x => b += x); q.on('end', async () => {
      const u = new URL(q.url, url), json = (o, s = 200) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); }, html = t => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<title>Stand-in</title>' + t); }; let m;
      if ((m = /^\/card\/(\w+)(\/\w+)?$/.exec(u.pathname))) { const o = su.checkouts[m[1]];
        if (m[2] === '/paid') { await su.pay(o); return html(`<p id="done">Paid</p><a id="back" href="${o.back}">Back to the shop</a>`); }
        if (m[2] === '/failed') { o.status = 'FAILED'; return html(`<p id="done">Declined</p><a id="back" href="${o.back}">Back to the shop</a>`); }
        return html(`<a id="pay" href="/card/${o.id}/paid">Pay ${o.amount}</a> <a id="fail" href="/card/${o.id}/failed">Card that is declined</a> <a id="leave" href="${o.back}">Leave</a>`); }
      su.asked++;
      if (su.down) return json({}, 503);
      if (q.headers.authorization !== 'Bearer ' + KEY) return json({ error_code: 'UNAUTHORIZED' }, 401);
      if (u.pathname === '/v0.1/memberships') return json({ items: [{ type: 'merchant', resource_id: CODE, resource: { name: 'Test Artist' } }] });
      if ((m = /^\/v1\/merchants\/(\w+)$/.exec(u.pathname))) return m[1] === CODE ? json({ merchant_code: CODE, sandbox: true, default_currency: 'EUR' }) : json({}, 404);
      if (u.pathname === '/v0.1/checkouts' && q.method === 'POST') { const d = JSON.parse(b);
        if (Object.values(su.checkouts).some(o => o.ref === d.checkout_reference)) return json({ error_code: 'DUPLICATED_CHECKOUT' }, 409);
        const id = 'SU' + (ids().length + 1); su.checkouts[id] = { id, ref: d.checkout_reference, amount: d.amount, back: d.redirect_url, hook: d.return_url, sent: d, status: 'PENDING' };
        return json({ id, status: 'PENDING', hosted_checkout_url: `${url}/card/${id}` }, 201); }
      if ((m = /^\/v0.1\/checkouts\/(\w+)$/.exec(u.pathname))) { const o = su.checkouts[m[1]]; if (!o) return json({}, 404);
        const x = { amount: su.say === 'amount' ? Math.round(o.amount * 100 - 1) / 100 : o.amount, currency: su.say === 'currency' ? 'GBP' : 'EUR', merchant_code: su.say === 'merchant' ? 'MOTHER99' : CODE };
        return json({ id: o.id, status: o.status, checkout_reference: su.say === 'reference' ? 'someone-else' : o.ref, ...x, transactions: o.status === 'PENDING' ? [] : [{ id: 'tx-' + o.id, transaction_code: 'T' + o.id, ...x, status: o.status === 'PAID' && su.say !== 'failed' ? 'SUCCESSFUL' : 'FAILED' }] }); }
      if ((m = /^\/v2.1\/merchants\/(\w+)\/transactions$/.exec(u.pathname))) { const o = su.checkouts[(u.searchParams.get('id') || '').slice(3)];
        return json({ id: 'tx-' + o.id, ...(su.fee === null ? {} : { fee_amount: Math.round(o.amount * 2.5) / 100 }) }); }
      json({}, 404);
    });
  });
  await new Promise(ok => server.listen(port, '127.0.0.1', ok));
  su.stop = () => server.close();
  return su;
}
