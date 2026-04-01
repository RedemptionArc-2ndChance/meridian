/**
 * Meridian — Autonomous Payment Wallet SDK for AI Agents on Stellar
 *
 * The missing payment layer for AI agents.
 * x402 middleware + allowance enforcement + agent-native USDC payments.
 *
 * Built for Stellar Hacks: Agents 2026
 * First x402 implementation on Stellar.
 *
 * @example
 * import { MeridianWallet, MeridianX402, USDC_MAINNET } from '@meridian/stellar-wallet';
 *
 * const wallet = new MeridianWallet({
 *   secretKey: process.env.STELLAR_SECRET_KEY,
 *   allowance: { maxPerTx: 25, maxPerDay: 100 }
 * });
 *
 * // Direct payment
 * const receipt = await wallet.pay({
 *   to: 'LazarusRedeems*lobstr.co',
 *   amount: '10',
 *   memo: 'Week 14 champion'
 * });
 *
 * // x402 agent payment
 * const x402 = new MeridianX402(wallet);
 * const response = await x402.fetch('https://api.example.com/premium');
 */

export { MeridianWallet, MeridianError, USDC_MAINNET, USDC_TESTNET, NETWORKS } from './wallet.mjs';
export { MeridianX402, X402Error, createX402DemoServer } from './x402.mjs';

export const VERSION = '0.1.0';
export const DESCRIPTION = 'Autonomous payment wallet SDK for AI agents on Stellar';
