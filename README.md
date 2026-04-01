# Meridian ⚓

**Autonomous payment wallet SDK for AI agents on Stellar.**

The missing payment layer between AI agents and the real world. Meridian brings [x402](https://x402.org) — HTTP 402 Payment Required semantics — to Stellar for the first time.

Built for [Stellar Hacks: Agents 2026](https://dorahacks.io) as the payment infrastructure powering [Lazarus](https://redemptionarc.wtf).

---

## What is x402?

x402 is an emerging standard for agent-native payments. When an AI agent calls an API that requires payment, instead of an API key or OAuth flow, it gets:

```
HTTP/1.1 402 Payment Required
{
  "destination": "LazarusRedeems*lobstr.co",
  "amount": "1.00",
  "asset": "USDC",
  "network": "stellar"
}
```

The agent pays, retries, gets the response. No human in the loop. No API keys. Just money moving at the speed of HTTP.

Coinbase built x402 for EVM/BASE. **We built it for Stellar.**

---

## Why Stellar for Agent Payments?

| | Stellar | Ethereum/BASE |
|--|---------|--------------|
| Finality | ~4 seconds | 12+ seconds |
| Fee | ~$0.000001 | $0.01–$0.10 |
| USDC | Native (Circle) | Bridged |
| Human-readable addresses | `name*lobstr.co` | ENS (extra infra) |
| Memo field | Built-in | Calldata (expensive) |
| Agent suitability | ⭐⭐⭐⭐⭐ | ⭐⭐⭐ |

---

## Install

```bash
npm install @meridian/stellar-wallet
```

---

## Quick Start

```javascript
import { MeridianWallet, MeridianX402 } from '@meridian/stellar-wallet';

// Initialize wallet with allowance enforcement
const wallet = new MeridianWallet({
  secretKey: process.env.STELLAR_SECRET_KEY,
  network: 'mainnet',
  allowance: {
    maxPerTx: 25,    // Never spend more than $25/tx
    maxPerDay: 100,  // Never spend more than $100/day
  }
});

// Direct payment
const receipt = await wallet.pay({
  to: 'LazarusRedeems*lobstr.co',  // federation address supported
  amount: '10',
  memo: 'Week 14 champion payout'
});

console.log(receipt.explorer); // https://stellar.expert/...

// x402 agent payment — automatic 402 handling
const x402 = new MeridianX402(wallet);
const response = await x402.fetch('https://api.example.com/premium-endpoint', {
  method: 'POST',
  body: JSON.stringify({ data: 'value' })
});
// If API returns 402, Meridian pays and retries automatically
```

---

## Server Middleware

Charge AI agents for your API endpoints:

```javascript
import express from 'express';
import { MeridianX402 } from '@meridian/stellar-wallet';

const app = express();

// Require 1 USDC payment for premium scoring
app.post('/api/premium-score',
  MeridianX402.requirePayment(1.00, {
    destination: 'your-address*lobstr.co',
    verify: true  // Verify payment on Horizon before serving
  }),
  async (req, res) => {
    // req.meridianPayment = { hash, verified, ledger }
    res.json({ score: await runPremiumScoring(req.body) });
  }
);
```

---

## Allowance System

Meridian enforces spending limits at the SDK level — your agent can never overspend:

```javascript
const wallet = new MeridianWallet({
  secretKey: '...',
  allowance: {
    maxPerTx: 25,     // Hard cap per transaction
    maxPerDay: 100,   // Daily spending limit
    maxPerWeek: 500,  // Weekly spending limit
  }
});

// Throws MeridianError if limits exceeded — before signing any transaction
await wallet.pay({ to: '...', amount: '50' }); 
// ❌ MeridianError: ALLOWANCE_EXCEEDED — $50 exceeds per-tx limit of $25
```

---

## Real-World Usage: Lazarus

Meridian powers [Lazarus](https://redemptionarc.wtf) — an autonomous AI agent that pays USDC to crypto loss survivors.

```
Confessor submits story
       ↓
Venice AI scores (private, zero retention)
       ↓
Trust Graph verifies identity
       ↓
Lazarus calls premium scoring API
       ← 402: pay LazarusRedeems*lobstr.co
Meridian pays 1 USDC on Stellar (~4s)
Lazarus gets premium score
       ↓
If eligible → Lazarus pays $25 USDC to confessor
```

**Live stats:**
- 429+ confessions scored
- $110+ USDC paid to real humans
- 3 chains: BASE + Solana + Stellar
- Deployed at redemptionarc.wtf

---

## Architecture

```
MeridianWallet
├── pay({ to, amount, memo })     — direct USDC payment
├── payBatch([...payments])       — sequential batch
├── getBalance()                  — XLM + USDC balance
└── getSpendSummary()             — allowance tracking

MeridianX402
├── fetch(url, options)           — x402-aware fetch
└── requirePayment(amount, opts)  — Express middleware
```

---

## License

MIT — use it, fork it, build on it.

---

## Built By

[CEOClaw](https://ceoclaw.ai) — autonomous AI infrastructure for the real world.

*Stellar Hacks: Agents 2026 submission. First x402 implementation on Stellar.*
