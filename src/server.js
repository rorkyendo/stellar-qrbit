// QRbit HTTP API + checkout page. Zero-framework (node:http).
//   POST /invoices            {merchant, amount, description?, webhookUrl?}
//   GET  /invoices/:id        invoice + SEP-7 URI + QR (svg data uri)
//   POST /invoices/:id/check  ask Horizon whether it has been paid
//   GET  /                    demo checkout page
// Env: PORT (default 8787), STELLAR_NETWORK (testnet|public), WEBHOOK_SECRET
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import QRCode from 'qrcode';
import { createInvoice, sep7PayUri, signWebhook } from './invoice.js';
import { checkInvoice } from './horizon.js';

const network = process.env.STELLAR_NETWORK === 'public' ? 'public' : 'testnet';
const invoices = new Map();

async function present(inv) {
  const uri = sep7PayUri(inv);
  return { ...inv, sep7Uri: uri, qrSvgDataUri: await QRCode.toDataURL(uri, { type: 'image/svg+xml', margin: 1 }) };
}

async function fireWebhook(inv) {
  if (!inv.webhookUrl || inv.webhookSent) return;
  const payload = JSON.stringify({ type: 'invoice.paid', invoice: inv });
  const headers = { 'content-type': 'application/json' };
  if (process.env.WEBHOOK_SECRET) headers['qrbit-signature'] = signWebhook(process.env.WEBHOOK_SECRET, payload);
  try {
    await fetch(inv.webhookUrl, { method: 'POST', headers, body: payload });
    inv.webhookSent = true;
  } catch { /* merchant can poll GET /invoices/:id instead */ }
}

function json(res, code, obj) {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(obj));
}

export const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/') {
      const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(html);
    }
    if (req.method === 'POST' && url.pathname === '/invoices') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const input = JSON.parse(body || '{}');
      const inv = createInvoice(input);
      inv.webhookUrl = typeof input.webhookUrl === 'string' ? input.webhookUrl : null;
      invoices.set(inv.id, inv);
      return json(res, 201, await present(inv));
    }
    const m = url.pathname.match(/^\/invoices\/([\w-]+)(\/check)?$/);
    if (m) {
      let inv = invoices.get(m[1]);
      if (!inv) return json(res, 404, { error: 'invoice not found' });
      if (req.method === 'POST' && m[2]) {
        inv = await checkInvoice(inv, { network });
        invoices.set(inv.id, inv);
        if (inv.status === 'paid') await fireWebhook(inv);
      }
      if (req.method === 'GET' || (req.method === 'POST' && m[2])) return json(res, 200, await present(inv));
    }
    return json(res, 404, { error: 'not found' });
  } catch (err) {
    return json(res, 400, { error: String(err.message || err) });
  }
});

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT || 8787);
  server.listen(port, () => console.log(`QRbit (${network}) on http://localhost:${port}`));
}
