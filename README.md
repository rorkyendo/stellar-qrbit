# QRbit — dynamic QR invoices on Stellar

**One merchant account. Many concurrent QR payments. Every payment matched to
exactly one invoice — verified on-chain, no keys held.**

QRbit is a checkout layer for Stellar modelled on how dynamic QRIS works for
Indonesian merchants: the customer scans a QR, pays the exact amount, and the
merchant's system learns about it in seconds via a signed webhook. The Stellar
twist is cleaner than QRIS's unique-nominal trick — each invoice carries a
random **memo id**, so amounts stay round and matching is exact.

Built for **Stellar Hacks: Full Orbit** (Dec 2026).

## What runs today (verified on testnet)

- `POST /invoices` → invoice + SEP-7 `web+stellar:pay` URI + QR (SVG)
- Checkout page at `/` that polls payment status live
- `POST /invoices/:id/check` → reads Horizon, settles only on exact
  destination + amount (stroop-exact) + memo id + native asset
- Signed webhooks (`invoice.paid`, HMAC-SHA256 `t=…,v1=…`)
- Expiry, idempotent settlement, over/under-payment never settles

**Testnet proof** (2026-12-19): merchant
`GCTU3OFYPZOG6QVNS7M73YRUOQB7J7EDPRSKZMCEVSRACJ76YLODJ7I5`, payment tx
`08d8fea19ce66747e1d725378a517a825e16a173b5cb51ddbb179ae1a0dc7ba8`,
ledger 6322679 — invoice flipped `pending → paid` from the Horizon check.

## How to run

```bash
npm install
npm test            # 6 unit tests
npm run demo:testnet  # Friendbot-funds two accounts, pays an invoice, verifies on Horizon
npm start           # http://localhost:8787  (STELLAR_NETWORK=public for mainnet reads)
```

No secrets, no API keys. QRbit is read-only against Horizon and never holds
merchant or payer keys — payment happens in the customer's own wallet via the
SEP-7 QR/link.

## API

| Endpoint | Body / result |
|---|---|
| `POST /invoices` | `{merchant, amount, description?, webhookUrl?}` → `201` invoice + `sep7Uri` + `qrSvgDataUri` |
| `GET /invoices/:id` | invoice + SEP-7 URI + QR |
| `POST /invoices/:id/check` | re-check Horizon; fires `invoice.paid` webhook once |

Env: `PORT` (8787), `STELLAR_NETWORK` (`testnet`|`public`), `WEBHOOK_SECRET`.

## Honest limitations

- Native XLM only in this build (USDC/other assets = asset code+issuer in the
  matcher, planned).
- Invoices are in-memory; a production deploy needs a database + a Horizon
  streaming watcher instead of polling.
- SEP-7 URI signing (`signature` param) not yet implemented.

## Why this market

Indonesia runs on QR payments (QRIS) but merchants still reconcile manually
and cross-border QR is limited. Stellar settles in ~5s for fractions of a
cent, and agent payments (x402/MPP) just landed — QRbit gives a merchant one
invoice primitive that a human scans **or** an agent pays programmatically,
with the same webhook either way.

MIT licensed.
