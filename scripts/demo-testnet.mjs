// End-to-end testnet demo: fund a merchant + a payer from Friendbot,
// create a QRbit invoice, pay it with the memo id, verify via Horizon.
// Keys are generated in memory and never written to disk. Testnet only.
import * as StellarSdk from '@stellar/stellar-sdk';
import { createInvoice, sep7PayUri } from '../src/invoice.js';
import { checkInvoice } from '../src/horizon.js';

const horizon = new StellarSdk.Horizon.Server('https://horizon-testnet.stellar.org');
const merchant = StellarSdk.Keypair.random();
const payer = StellarSdk.Keypair.random();
console.log('merchant', merchant.publicKey());
console.log('payer   ', payer.publicKey());

for (const kp of [merchant, payer]) {
  const r = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}`);
}
console.log('funded both accounts via Friendbot');

const invoice = createInvoice({ merchant: merchant.publicKey(), amount: '2.5', description: 'QRbit demo invoice' });
console.log('invoice', invoice.id, 'memoId', invoice.memoId);
console.log('SEP-7  ', sep7PayUri(invoice));

const account = await horizon.loadAccount(payer.publicKey());
const tx = new StellarSdk.TransactionBuilder(account, {
  fee: StellarSdk.BASE_FEE,
  networkPassphrase: StellarSdk.Networks.TESTNET,
})
  .addOperation(StellarSdk.Operation.payment({
    destination: merchant.publicKey(),
    asset: StellarSdk.Asset.native(),
    amount: invoice.amount,
  }))
  .addMemo(StellarSdk.Memo.id(String(invoice.memoId)))
  .setTimeout(120)
  .build();
tx.sign(payer);
const result = await horizon.submitTransaction(tx);
console.log('payment tx', result.hash);

const settled = await checkInvoice(invoice, { network: 'testnet' });
console.log('invoice status after Horizon check:', settled.status);
console.log(JSON.stringify(settled.payment, null, 2));
if (settled.status !== 'paid') process.exit(1);
console.log('OK — invoice settled on Stellar testnet');
