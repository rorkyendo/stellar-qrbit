// Horizon watcher: fetch recent payments to the merchant account and
// settle any invoice they match. Read-only — QRbit never holds keys.
import { settle, isExpired } from './invoice.js';

export const HORIZON = {
  testnet: 'https://horizon-testnet.stellar.org',
  public: 'https://horizon.stellar.org',
};

export async function fetchPayments(accountId, { network = 'testnet', limit = 50, fetchImpl = fetch } = {}) {
  const url = `${HORIZON[network]}/accounts/${accountId}/payments?order=desc&limit=${limit}&join=transactions`;
  const res = await fetchImpl(url, { headers: { accept: 'application/json' } });
  if (res.status === 404) return []; // account not funded yet
  if (!res.ok) throw new Error(`Horizon ${res.status} for ${accountId}`);
  const body = await res.json();
  return (body._embedded?.records ?? []).map((op) => ({
    ...op,
    memo_type: op.transaction?.memo_type,
    memo: op.transaction?.memo,
    ledger: op.transaction?.ledger,
  }));
}

/** Check one invoice against the chain. Returns the (possibly updated) invoice. */
export async function checkInvoice(invoice, opts = {}) {
  if (invoice.status === 'paid') return invoice;
  if (isExpired(invoice)) return { ...invoice, status: 'expired' };
  const ops = await fetchPayments(invoice.merchant, opts);
  for (const op of ops) {
    const updated = settle(invoice, op);
    if (updated.status === 'paid') return updated;
  }
  return invoice;
}
