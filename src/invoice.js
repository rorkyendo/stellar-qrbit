// QRbit core: invoice model, SEP-7 payment URI, and payment matching.
// Pure functions, no network — the Horizon watcher lives in horizon.js.
import { randomInt, createHmac, timingSafeEqual } from 'node:crypto';

export const STROOPS_PER_XLM = 10_000_000n;

/** Parse a decimal XLM amount string into stroops (bigint). Max 7 dp. */
export function parseAmountToStroops(amount) {
  if (typeof amount !== 'string' || !/^\d+(\.\d{1,7})?$/.test(amount.trim())) {
    throw new Error(`invalid amount: ${amount}`);
  }
  const [whole, frac = ''] = amount.trim().split('.');
  const stroops = BigInt(whole) * STROOPS_PER_XLM + BigInt(frac.padEnd(7, '0') || '0');
  if (stroops <= 0n) throw new Error('amount must be positive');
  return stroops;
}

export function stroopsToAmount(stroops) {
  const s = BigInt(stroops);
  const whole = s / STROOPS_PER_XLM;
  const frac = (s % STROOPS_PER_XLM).toString().padStart(7, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/** Stellar account ids are 56-char base32 starting with G. */
export function isStellarAccountId(id) {
  return typeof id === 'string' && /^G[A-Z2-7]{55}$/.test(id);
}

/**
 * Create an invoice. Each invoice gets a random 32-bit memo id — that is
 * what lets one merchant account receive many concurrent QR payments and
 * still match every payment to exactly one invoice (the same trick dynamic
 * QRIS uses with unique nominal amounts, but cleaner: amount stays round).
 */
export function createInvoice({ merchant, amount, asset = 'XLM', description = '', ttlSeconds = 900, now = Date.now() }) {
  if (!isStellarAccountId(merchant)) throw new Error('merchant must be a Stellar account id (G...)');
  if (asset !== 'XLM') throw new Error('only native XLM is supported in this build');
  const stroops = parseAmountToStroops(amount);
  const memoId = randomInt(1, 0xffffffff);
  return {
    id: `inv_${memoId.toString(36)}_${now.toString(36)}`,
    merchant,
    amount: stroopsToAmount(stroops),
    amountStroops: stroops.toString(),
    asset,
    description: String(description).slice(0, 120),
    memoId,
    memoType: 'id',
    status: 'pending', // pending | paid | expired
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttlSeconds * 1000).toISOString(),
    payment: null,
  };
}

/** SEP-7 `web+stellar:pay` URI — wallets render this as a scannable QR. */
export function sep7PayUri(invoice, { originDomain } = {}) {
  const p = new URLSearchParams({
    destination: invoice.merchant,
    amount: invoice.amount,
    memo: String(invoice.memoId),
    memo_type: 'MEMO_ID',
  });
  if (invoice.description) p.set('msg', invoice.description.slice(0, 300));
  if (originDomain) p.set('origin_domain', originDomain);
  return `web+stellar:pay?${p.toString()}`;
}

export function isExpired(invoice, now = Date.now()) {
  return invoice.status === 'pending' && now > Date.parse(invoice.expiresAt);
}

/**
 * Does a Horizon payment operation (with its transaction memo attached)
 * settle this invoice? Exact amount, exact destination, exact memo id,
 * native asset, successful transaction. Over/under-payment does not settle.
 */
export function matchPayment(invoice, op) {
  if (!op || op.type !== 'payment') return false;
  if (op.transaction_successful === false) return false;
  if (op.to !== invoice.merchant) return false;
  if (op.asset_type !== 'native') return false;
  if (String(op.memo_type) !== 'id' || String(op.memo) !== String(invoice.memoId)) return false;
  let paid;
  try { paid = parseAmountToStroops(String(op.amount)); } catch { return false; }
  return paid === BigInt(invoice.amountStroops);
}

/** Apply a matching payment. Idempotent: a paid invoice never changes. */
export function settle(invoice, op) {
  if (invoice.status === 'paid') return invoice;
  if (!matchPayment(invoice, op)) return invoice;
  return {
    ...invoice,
    status: 'paid',
    payment: {
      txHash: op.transaction_hash,
      from: op.from,
      amount: String(op.amount),
      ledger: op.ledger ?? null,
      paidAt: op.created_at ?? new Date().toISOString(),
    },
  };
}

/** HMAC-SHA256 webhook signature, `t=<unix>,v1=<hex>` like Stripe's. */
export function signWebhook(secret, payload, timestamp = Math.floor(Date.now() / 1000)) {
  const sig = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex');
  return `t=${timestamp},v1=${sig}`;
}

export function verifyWebhook(secret, payload, header) {
  const parts = Object.fromEntries(String(header).split(',').map((kv) => kv.split('=')));
  if (!parts.t || !parts.v1) return false;
  const expected = createHmac('sha256', secret).update(`${parts.t}.${payload}`).digest('hex');
  const a = Buffer.from(expected); const b = Buffer.from(parts.v1);
  return a.length === b.length && timingSafeEqual(a, b);
}
