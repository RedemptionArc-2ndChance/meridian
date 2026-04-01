/**
 * Meridian — Core Wallet
 * Autonomous payment wallet for AI agents on Stellar
 *
 * @example
 * const wallet = new MeridianWallet({
 *   secretKey: 'S...',
 *   allowance: { maxPerTx: 25, maxPerDay: 100, asset: 'USDC' }
 * });
 * const receipt = await wallet.pay({ to: 'G...', amount: '10', memo: 'confession-123' });
 */

import {
  Horizon, Asset, Keypair, TransactionBuilder,
  Networks, Operation, Memo, StrKey
} from '@stellar/stellar-sdk';

// Circle's native USDC on Stellar mainnet
export const USDC_MAINNET = new Asset('USDC', 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN');
export const USDC_TESTNET = new Asset('USDC', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5');

export const NETWORKS = {
  mainnet: { passphrase: Networks.PUBLIC, horizon: 'https://horizon.stellar.org' },
  testnet: { passphrase: Networks.TESTNET, horizon: 'https://horizon-testnet.stellar.org' },
};

export class MeridianWallet {
  constructor(config) {
    this.secretKey = config.secretKey;
    this.keypair = Keypair.fromSecret(config.secretKey);
    this.publicKey = this.keypair.publicKey();
    this.network = config.network || 'mainnet';
    this.asset = config.asset || USDC_MAINNET;

    // Allowance config — enforced at SDK level
    this.allowance = {
      maxPerTx: config.allowance?.maxPerTx || 25,
      maxPerDay: config.allowance?.maxPerDay || 100,
      maxPerWeek: config.allowance?.maxPerWeek || 500,
    };

    // Spend tracking (in-memory — for persistent, use DB adapter)
    this._spent = { day: 0, week: 0, lastReset: Date.now() };

    // Hooks
    this.onPayment = config.onPayment || null;
    this.onError = config.onError || null;

    const net = NETWORKS[this.network];
    this.server = new Horizon.Server(net.horizon);
    this.networkPassphrase = net.passphrase;

    console.log(`[Meridian] Wallet initialized`);
    console.log(`[Meridian] Public key: ${this.publicKey}`);
    console.log(`[Meridian] Network: ${this.network}`);
    console.log(`[Meridian] Allowance: $${this.allowance.maxPerTx}/tx · $${this.allowance.maxPerDay}/day`);
  }

  // ── Balance check ──────────────────────────────────────────────────────────
  async getBalance() {
    const acc = await this.server.loadAccount(this.publicKey);
    const xlm = acc.balances.find(b => b.asset_type === 'native');
    const usdc = acc.balances.find(
      b => b.asset_type !== 'native' &&
           b.asset_code === this.asset.code &&
           b.asset_issuer === this.asset.issuer
    );
    return {
      xlm: parseFloat(xlm?.balance || 0),
      usdc: parseFloat(usdc?.balance || 0),
      raw: acc.balances,
    };
  }

  // ── Allowance enforcement ──────────────────────────────────────────────────
  _checkAllowance(amount) {
    const amt = parseFloat(amount);

    // Reset daily counter if needed
    const now = Date.now();
    const hoursSinceReset = (now - this._spent.lastReset) / 3600000;
    if (hoursSinceReset >= 24) {
      this._spent.day = 0;
      this._spent.lastReset = now;
    }

    if (amt > this.allowance.maxPerTx) {
      throw new MeridianError(
        `ALLOWANCE_EXCEEDED`,
        `Payment of $${amt} exceeds per-tx limit of $${this.allowance.maxPerTx}`
      );
    }
    if (this._spent.day + amt > this.allowance.maxPerDay) {
      throw new MeridianError(
        `DAILY_LIMIT_EXCEEDED`,
        `Payment would exceed daily limit ($${this.allowance.maxPerDay}). Spent today: $${this._spent.day}`
      );
    }
  }

  _recordSpend(amount) {
    const amt = parseFloat(amount);
    this._spent.day += amt;
    this._spent.week += amt;
  }

  // ── Core pay function ──────────────────────────────────────────────────────
  async pay({ to, amount, memo = '', asset = null }) {
    // Resolve federation address if needed (name*domain.co)
    let destination = to;
    if (to.includes('*')) {
      destination = await this._resolveFederation(to);
    }

    // Validate Stellar address
    if (!StrKey.isValidEd25519PublicKey(destination)) {
      throw new MeridianError('INVALID_ADDRESS', `Invalid Stellar address: ${destination}`);
    }

    // Check allowance
    this._checkAllowance(amount);

    // Check balance
    const balance = await this.getBalance();
    if (balance.usdc < parseFloat(amount)) {
      throw new MeridianError(
        'INSUFFICIENT_FUNDS',
        `Insufficient USDC: have ${balance.usdc}, need ${amount}`
      );
    }

    // Build and submit transaction
    const payAsset = asset || this.asset;
    const sourceAccount = await this.server.loadAccount(this.publicKey);

    const txBuilder = new TransactionBuilder(sourceAccount, {
      fee: '1000', // ~$0.000001
      networkPassphrase: this.networkPassphrase,
    }).addOperation(Operation.payment({
      destination,
      asset: payAsset,
      amount: amount.toString(),
    }));

    // Add memo if provided (max 28 chars on Stellar)
    if (memo) {
      txBuilder.addMemo(Memo.text(memo.substring(0, 28)));
    }

    const tx = txBuilder.setTimeout(30).build();
    tx.sign(this.keypair);

    const result = await this.server.submitTransaction(tx);

    // Record spend
    this._recordSpend(amount);

    const receipt = {
      id: result.hash,
      from: this.publicKey,
      to: destination,
      to_federation: to.includes('*') ? to : null,
      amount: parseFloat(amount),
      asset: payAsset.code,
      network: this.network,
      memo,
      ledger: result.ledger,
      timestamp: new Date().toISOString(),
      explorer: `https://stellar.expert/explorer/${this.network === 'mainnet' ? 'public' : 'testnet'}/tx/${result.hash}`,
    };

    // Fire payment hook
    if (this.onPayment) await this.onPayment(receipt);

    return receipt;
  }

  // ── Federation address resolver ────────────────────────────────────────────
  async _resolveFederation(address) {
    const [name, domain] = address.split('*');
    const res = await fetch(
      `https://${domain}/.well-known/stellar.toml`
    ).catch(() => null);

    // Try standard federation lookup
    const fedRes = await fetch(
      `https://federation.stellar.org/?q=${encodeURIComponent(address)}&type=name`
    );
    const data = await fedRes.json();
    if (!data.account_id) throw new MeridianError('FEDERATION_FAILED', `Could not resolve ${address}`);
    return data.account_id;
  }

  // ── Batch payments ─────────────────────────────────────────────────────────
  async payBatch(payments) {
    const results = [];
    for (const p of payments) {
      try {
        const receipt = await this.pay(p);
        results.push({ success: true, receipt });
      } catch (e) {
        results.push({ success: false, error: e.message, payment: p });
        if (this.onError) this.onError(e, p);
      }
      // Small delay between txs to avoid sequence conflicts
      await new Promise(r => setTimeout(r, 500));
    }
    return results;
  }

  // ── Spend summary ──────────────────────────────────────────────────────────
  getSpendSummary() {
    return {
      today: this._spent.day,
      week: this._spent.week,
      remaining_today: Math.max(0, this.allowance.maxPerDay - this._spent.day),
      allowance: this.allowance,
    };
  }
}

// ── Custom error ─────────────────────────────────────────────────────────────
export class MeridianError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = 'MeridianError';
  }
}
