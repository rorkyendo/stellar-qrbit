# QRbit — run instructions for judges/agents

```bash
npm install
npm test              # expect 6/6 pass
npm run demo:testnet  # expect: funded via Friendbot -> payment tx -> status paid -> OK
npm start             # checkout page + API on http://localhost:8787
```

No env vars or secrets required for testnet. Optional: `PORT`,
`STELLAR_NETWORK=public`, `WEBHOOK_SECRET`.
