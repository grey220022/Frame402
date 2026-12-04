/**
 * Same ceiling as ProductVault.maxPerBuy on signet.
 * The unit is the contract's internal token balance, not sats held by the vault.
 * Only the contract owner can change the on-chain value. Gas is still paid in sats.
 */
export const MAX_PER_BUY_TOKENS = 10_000;

export const CONTRACT_ADDRESS = "0x377ca3195f1a1d6853736dd2f75dbe21a3ba9bb1";

export const VAULT_ADDRESS = "tb1p57ysjvfu9ar9tlldvw00q7t3hcn5v6s6nh4wctcw22j9z5a7d4gqejgcyd";
