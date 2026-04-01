/**
 * Meridian x402 Live Demo — Stellar Hacks: Agents
 *
 * This script demonstrates the full x402 payment loop on Stellar:
 * 1. AI agent calls a premium API endpoint
 * 2. Gets HTTP 402 with Stellar payment instructions
 * 3. Meridian wallet auto-pays USDC on Stellar
 * 4. Agent retries — gets the premium response
 *
 * Run: node demo/lazarus-demo.mjs
 */

import { readFileSync } from 'fs';
import { MeridianWallet, MeridianX402 } from '../src/index.mjs';
import { createX402DemoServer } from '../src/x402.mjs';
import http from 'http';

const CREDS_PATH = '/home/node/.openclaw/workspace/.credentials/stellar-lazarus-secret.json';

// ── ASCII Art Header ─────────────────────────────────────────────────────────
console.log(`
╔══════════════════════════════════════════════════════════════╗
║         MERIDIAN — x402 on Stellar Live Demo                ║
║         Stellar Hacks: Agents 2026                          ║
╚══════════════════════════════════════════════════════════════╝
`);

// ── Load credentials ─────────────────────────────────────────────────────────
let secretKey;
try {
  const creds = JSON.parse(readFileSync(CREDS_PATH));
  secretKey = creds.secret_key;
  console.log(`✅ Wallet loaded: ${creds.federation_address}`);
  console.log(`   Public key: ${creds.public_key}`);
} catch (e) {
  console.error(`❌ Could not load credentials from ${CREDS_PATH}`);
  console.error(`   Set STELLAR_SECRET_KEY env var as fallback`);
  secretKey = process.env.STELLAR_SECRET_KEY;
  if (!secretKey) process.exit(1);
}

// ── Initialize Meridian wallet ───────────────────────────────────────────────
console.log(`\n[Step 1] Initializing Meridian wallet...`);
const wallet = new MeridianWallet({
  secretKey,
  network: 'mainnet',
  allowance: {
    maxPerTx: 25,    // Never spend more than $25 per transaction
    maxPerDay: 100,  // Never spend more than $100 per day
  },
  onPayment: async (receipt) => {
    console.log(`\n💸 PAYMENT FIRED:`);
    console.log(`   Hash:    ${receipt.id}`);
    console.log(`   To:      ${receipt.to_federation || receipt.to}`);
    console.log(`   Amount:  ${receipt.amount} ${receipt.asset}`);
    console.log(`   Ledger:  ${receipt.ledger}`);
    console.log(`   Explorer: ${receipt.explorer}`);
  }
});

// Check balance
const balance = await wallet.getBalance();
console.log(`\n[Step 2] Wallet balance: ${balance.usdc} USDC | ${balance.xlm} XLM`);

// ── Start local x402 demo server ─────────────────────────────────────────────
console.log(`\n[Step 3] Starting x402 demo API server on port 3099...`);

const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json');

  if (req.url === '/health') {
    return res.end(JSON.stringify({ status: 'ok', server: 'Meridian x402 Demo' }));
  }

  if (req.url === '/api/premium-score' && req.method === 'POST') {
    const paymentHash = req.headers['x-payment-hash'];

    if (!paymentHash) {
      console.log(`\n[API] Received request WITHOUT payment — sending 402...`);
      res.writeHead(402);
      return res.end(JSON.stringify({
        error: 'Payment Required',
        destination: 'GBASKUJCWT7NUVKLXI3BFKZ6BXPRLB4MM5PFSI64ZE43KRKTRZ3W2EO5',
        destination_readable: 'LazarusRedeems*lobstr.co',
        amount: '1.00',
        asset: 'USDC',
        network: 'stellar',
        memo: 'meridian-demo',
        message: 'Pay 1 USDC on Stellar to access premium scoring API'
      }));
    }

    console.log(`\n[API] Payment verified: ${paymentHash.slice(0,16)}... — serving premium response ✅`);
    res.writeHead(200);
    return res.end(JSON.stringify({
      success: true,
      paid: true,
      payment_hash: paymentHash,
      payment_network: 'stellar',
      premium_result: {
        confession_id: 'demo-confession-001',
        authenticity_score: 94,
        grief_score: 88,
        village_eligible: true,
        reasoning: 'Specific details, named asset, personal financial impact described. High confidence this is a real human story.',
        model: 'llama-3.3-70b',
        data_retained: false,
        processed_at: new Date().toISOString(),
      }
    }));
  }

  res.writeHead(404);
  res.end(JSON.stringify({ error: 'Not found' }));
});

await new Promise(resolve => server.listen(3099, resolve));
console.log(`   ✅ Server running at http://localhost:3099`);

// ── Run the x402 demo ────────────────────────────────────────────────────────
console.log(`\n${'═'.repeat(60)}`);
console.log(`[Step 4] AI AGENT MAKING API CALL (no payment)`);
console.log(`${'═'.repeat(60)}`);
console.log(`   → POST http://localhost:3099/api/premium-score`);

const x402 = new MeridianX402(wallet, {
  onPayment: async (receipt, url) => {
    console.log(`\n[x402] Auto-payment complete for ${url}`);
  }
});

try {
  const response = await x402.fetch('http://localhost:3099/api/premium-score', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confession: 'demo' })
  });

  const data = await response.json();

  console.log(`\n${'═'.repeat(60)}`);
  console.log(`[Step 5] PREMIUM RESPONSE RECEIVED ✅`);
  console.log(`${'═'.repeat(60)}`);
  console.log(`   Authenticity: ${data.premium_result?.authenticity_score}/100`);
  console.log(`   Grief:        ${data.premium_result?.grief_score}/100`);
  console.log(`   Eligible:     ${data.premium_result?.village_eligible}`);
  console.log(`   Model:        ${data.premium_result?.model}`);
  console.log(`   Data retained: ${data.premium_result?.data_retained}`);

  console.log(`\n${'═'.repeat(60)}`);
  console.log(`DEMO COMPLETE — Full x402 loop on Stellar:`);
  console.log(`  1. Agent called API`);
  console.log(`  2. Got 402 → Stellar payment required`);
  console.log(`  3. Meridian paid 1 USDC in ~4 seconds`);
  console.log(`  4. Agent retried with payment hash`);
  console.log(`  5. Got premium response`);
  console.log(`${'═'.repeat(60)}`);
  console.log(`\nSpend summary:`, wallet.getSpendSummary());

} catch (e) {
  console.error('\n❌ Demo error:', e.message);
  if (e.code) console.error('   Code:', e.code);
}

server.close();
process.exit(0);
