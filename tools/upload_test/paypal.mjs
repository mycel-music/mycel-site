/* A stand-in for PayPal's sandbox on this computer, so that a check can buy something from start to download. The worker
   uses it only through PAYPAL_STANDIN, which takes no other address than 127.0.0.1 (ppBase). It proves the site's own
   code, not PayPal's answers: a purchase in the real sandbox stays a step by hand.
   say: how the next capture goes. 'ok', 'pending', 'amount' (a cent short), 'currency', 'declined' */
import http from 'node:http';
export async function startPaypal(port) {
  const pp = { orders: {}, say: 'ok', captures: 0, vars: { PAYPAL_SANDBOX_CLIENT_ID: 'stand-in-id', PAYPAL_SANDBOX_SECRET: 'stand-in-secret', PAYPAL_STANDIN: `http://127.0.0.1:${port}` } };
  const server = http.createServer((q, r) => {
    let b = ''; q.on('data', x => b += x); q.on('end', () => {
      const u = new URL(q.url, 'http://x'), json = (o, s = 200) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); }; let m;
      if (u.pathname === '/v1/oauth2/token') return json({ access_token: 'stand-in' });
      if (u.pathname === '/v2/checkout/orders' && q.method === 'POST') {
        const d = JSON.parse(b), id = 'PP' + (Object.keys(pp.orders).length + 1), x = d.payment_source.paypal.experience_context;
        pp.orders[id] = { id, unit: d.purchase_units[0], back: x.return_url, cancel: x.cancel_url, status: 'CREATED' };
        return json({ id, links: [{ rel: 'payer-action', href: `http://127.0.0.1:${port}/pay/${id}` }] }, 201);
      }
      if ((m = /^\/pay\/(\w+)$/.exec(u.pathname))) { const o = pp.orders[m[1]]; r.writeHead(200, { 'content-type': 'text/html' });
        return r.end(`<title>Stand-in</title><a id="pay" href="${o.back}&token=${o.id}&PayerID=x">Pay ${o.unit.amount.value}</a> <a id="cancel" href="${o.cancel}${o.cancel.includes('?') ? '&' : '?'}token=${o.id}">Cancel</a>`); }
      if ((m = /^\/v2\/checkout\/orders\/(\w+)(\/capture)?$/.exec(u.pathname))) {
        const o = pp.orders[m[1]], a = o.unit.amount; if (!m[2]) return json({ id: o.id, status: o.status });
        if (pp.say === 'declined') return json({ name: 'UNPROCESSABLE_ENTITY', details: [{ issue: 'INSTRUMENT_DECLINED', description: 'declined' }] }, 422);
        pp.captures++; o.status = 'COMPLETED'; const cents = Math.round(a.value * 100), fee = Math.round(cents * .0299 + 39);
        return json({ status: 'COMPLETED', payer: { email_address: 'buyer@example.com', name: { given_name: 'Test', surname: 'Buyer' }, address: { country_code: 'DE' } },
          purchase_units: [{ payments: { captures: [{ id: 'CAP' + o.id, status: pp.say === 'pending' ? 'PENDING' : 'COMPLETED', amount: { value: ((cents - (pp.say === 'amount' ? 1 : 0)) / 100).toFixed(2), currency_code: pp.say === 'currency' ? 'USD' : 'EUR' },
            seller_receivable_breakdown: { paypal_fee: { currency_code: 'EUR', value: (fee / 100).toFixed(2) } } }] } }] }, 201);
      }
      json({ name: 'NOT_FOUND' }, 404);
    });
  });
  await new Promise(ok => server.listen(port, '127.0.0.1', ok));
  pp.stop = () => server.close();
  return pp;
}
