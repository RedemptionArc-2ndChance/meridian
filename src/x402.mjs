/**
 * Meridian x402 Middleware
 * HTTP 402 Payment Required — Stellar implementation
 *
 * x402 is the emerging standard for agent-native payments.
 * Coinbase built it for BASE/EVM. We built it for Stellar.
 *
 * Flow:
 *   Agent → API call
 *          ← 402 { destination, amount, asset, network: 'stellar' }
 *   Agent pays via Meridian wallet
 *   Agent → retry with X-Payment-Hash header
 *          ← 200 OK
 *
 * @example
 * const x402 = new MeridianX402(wallet);
 * const result = await x402.fetch('https://api.example.com/premium', { method: 'POST' });
 */

import { MeridianWallet } from './wallet.mjs';

export class MeridianX402 {
  constructor(wallet, options = {}) {
    this.wallet = wallet;
    this.maxRetries = options.maxRetries || 1;
    this.onPayment = options.onPayment || null;
  }

  // ── x402-aware fetch ───────────────────────────────────────────────────────
  async fetch(url, options = {}, retryCount = 0) {
    const response = await globalThis.fetch(url, options);

    // Standard request — return as-is
    if (response.status !== 402) return response;

    // 402 Payment Required
    if (retryCount >= this.maxRetries) {
      throw new X402Error('MAX_RETRIES', `402 received but max retries (${this.maxRetries}) exceeded`);
    }

    // Parse payment requirements from response
    let paymentRequired;
    try {
      paymentRequired = await response.json();
    } catch {
      throw new X402Error('INVALID_402', '402 response body is not valid JSON');
    }

    const { destination, amount, asset, memo, network } = paymentRequired;

    // Validate this is a Stellar payment request
    if (network && network !== 'stellar') {
      throw new X402Error('WRONG_NETWORK', `Expected stellar payment, got: ${network}`);
    }
    if (!destination || !amount) {
      throw new X402Error('INVALID_402', '402 missing required fields: destination, amount');
    }

    console.log(`[x402] 402 received — paying ${amount} ${asset || 'USDC'} to ${destination}`);

    // Pay via Meridian wallet
    const receipt = await this.wallet.pay({
      to: destination,
      amount,
      memo: memo || `x402:${new URL(url).pathname.slice(0, 20)}`,
    });

    console.log(`[x402] Payment confirmed: ${receipt.id}`);
    console.log(`[x402] Retrying request with payment proof...`);

    if (this.onPayment) await this.onPayment(receipt, url);

    // Retry with payment proof headers
    const retryOptions = {
      ...options,
      headers: {
        ...(options.headers || {}),
        'X-Payment-Hash': receipt.id,
        'X-Payment-Network': 'stellar',
        'X-Payment-Amount': amount,
        'X-Payment-Asset': asset || 'USDC',
      }
    };

    return this.fetch(url, retryOptions, retryCount + 1);
  }

  // ── Express/Node middleware ────────────────────────────────────────────────
  // Use this on your API server to charge agents for premium endpoints
  static requirePayment(amount, options = {}) {
    return async (req, res, next) => {
      const paymentHash = req.headers['x-payment-hash'];
      const paymentNetwork = req.headers['x-payment-network'];

      if (!paymentHash || paymentNetwork !== 'stellar') {
        // No payment — send 402
        return res.status(402).json({
          error: 'Payment Required',
          destination: options.destination,
          amount: amount.toString(),
          asset: options.asset || 'USDC',
          network: 'stellar',
          memo: options.memo || req.path,
          message: `This endpoint requires ${amount} USDC on Stellar. Pay to ${options.destination} and retry with X-Payment-Hash header.`
        });
      }

      // Payment hash present — optionally verify on Horizon
      if (options.verify) {
        try {
          const server = new (await import('@stellar/stellar-sdk')).Horizon.Server('https://horizon.stellar.org');
          const tx = await server.transactions().transaction(paymentHash).call();
          req.meridianPayment = { hash: paymentHash, verified: true, ledger: tx.ledger_attr };
        } catch {
          return res.status(402).json({ error: 'Payment verification failed', hash: paymentHash });
        }
      } else {
        req.meridianPayment = { hash: paymentHash, verified: false };
      }

      next();
    };
  }
}

// ── Demo server — the API that charges via x402 ───────────────────────────────
// This is what we run during the hackathon demo
export async function createX402DemoServer(port = 3099) {
  // Minimal HTTP server — no express dependency
  const http = (await import('http')).default;

  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');

    if (req.url === '/health') {
      return res.end(JSON.stringify({ status: 'ok', service: 'Meridian x402 Demo Server' }));
    }

    if (req.url === '/api/premium-score') {
      const paymentHash = req.headers['x-payment-hash'];

      if (!paymentHash) {
        // Demand payment
        res.writeHead(402);
        return res.end(JSON.stringify({
          error: 'Payment Required',
          destination: 'LazarusRedeems*lobstr.co',
          amount: '1.00',
          asset: 'USDC',
          network: 'stellar',
          memo: 'premium-score-api',
          message: 'Pay 1 USDC on Stellar to access premium AI scoring. Send to LazarusRedeems*lobstr.co and retry with X-Payment-Hash header.'
        }));
      }

      // Payment received — serve premium content
      res.writeHead(200);
      return res.end(JSON.stringify({
        success: true,
        payment_hash: paymentHash,
        premium_score: {
          authenticity: 94,
          grief: 88,
          village_eligible: true,
          reasoning: 'High authenticity — specific timeline, named asset, personal consequence described.',
          model: 'llama-3.3-70b (Venice private AI)',
          data_retained: false,
        },
        message: 'Premium scoring complete. Your confession has been scored by private AI with zero data retention.'
      }));
    }

    res.writeHead(404);
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  server.listen(port, () => {
    console.log(`[Meridian] x402 demo server running on port ${port}`);
    console.log(`[Meridian] Endpoint: POST /api/premium-score`);
    console.log(`[Meridian] Without payment: 402 + Stellar payment instructions`);
    console.log(`[Meridian] With X-Payment-Hash: 200 + premium AI score`);
  });

  return server;
}

export class X402Error extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = 'X402Error';
  }
}
