import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInvoice, sep7PayUri, matchPayment, settle, parseAmountToStroops, stroopsToAmount, signWebhook, verifyWebhook, isExpired } from '../src/invoice.js';

const MERCHANT = 'G' + 'A'.repeat(55);
const inv = () => createInvoice({ merchant: MERCHANT, amount: '2.5', description: 'kopi' });
const opFor = (invoice, over = {}) => ({
  type: 'payment', to: MERCHANT, from: 'G' + 'B'.repeat(55), asset_type: 'native',
  amount: '2.5000000', memo_type: 'id', memo: String(invoice.memoId),
  transaction_hash: 'abc123', transaction_successful: true, created_at: '2026-12-19T00:00:00Z', ...over,
});

test('amount parsing is exact stroops, rejects junk', () => {
  assert.equal(parseAmountToStroops('2.5'), 25_000_000n);
  assert.equal(parseAmountToStroops('0.0000001'), 1n);
  assert.equal(stroopsToAmount(25_000_000n), '2.5');
  assert.throws(() => parseAmountToStroops('1.00000001'));
  assert.throws(() => parseAmountToStroops('-1'));
  assert.throws(() => parseAmountToStroops('0'));
  assert.throws(() => parseAmountToStroops('1e3'));
});

test('invoice has unique memo id and SEP-7 uri carries it', () => {
  const a = inv(); const b = inv();
  assert.notEqual(a.memoId, b.memoId);
  const uri = sep7PayUri(a);
  assert.ok(uri.startsWith('web+stellar:pay?'));
  assert.ok(uri.includes(`destination=${MERCHANT}`));
  assert.ok(uri.includes(`memo=${a.memoId}`));
  assert.ok(uri.includes('memo_type=MEMO_ID'));
});

test('matching payment settles; wrong memo/amount/destination does not', () => {
  const a = inv();
  assert.equal(matchPayment(a, opFor(a)), true);
  assert.equal(matchPayment(a, opFor(a, { memo: '999' })), false);
  assert.equal(matchPayment(a, opFor(a, { amount: '2.4' })), false);
  assert.equal(matchPayment(a, opFor(a, { amount: '3' })), false); // overpay does not settle
  assert.equal(matchPayment(a, opFor(a, { to: 'G' + 'C'.repeat(55) })), false);
  assert.equal(matchPayment(a, opFor(a, { asset_type: 'credit_alphanum4' })), false);
  assert.equal(matchPayment(a, opFor(a, { transaction_successful: false })), false);
});

test('settle is idempotent', () => {
  const a = inv();
  const paid = settle(a, opFor(a));
  assert.equal(paid.status, 'paid');
  assert.equal(paid.payment.txHash, 'abc123');
  assert.equal(settle(paid, opFor(a, { transaction_hash: 'other' })).payment.txHash, 'abc123');
});

test('expiry and webhook signature', () => {
  const a = createInvoice({ merchant: MERCHANT, amount: '1', ttlSeconds: 60, now: 1_000_000 });
  assert.equal(isExpired(a, 1_030_000), false);
  assert.equal(isExpired(a, 1_061_000), true);
  const header = signWebhook('s3cret', '{"x":1}', 1700000000);
  assert.equal(verifyWebhook('s3cret', '{"x":1}', header), true);
  assert.equal(verifyWebhook('s3cret', '{"x":2}', header), false);
  assert.equal(verifyWebhook('wrong', '{"x":1}', header), false);
});

test('bad merchant id rejected', () => {
  assert.throws(() => createInvoice({ merchant: 'not-an-account', amount: '1' }));
});
