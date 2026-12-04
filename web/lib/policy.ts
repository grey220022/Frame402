/**
 * Same ceiling as ProductVault.maxPerBuy on signet.
 * The unit is the contract's internal token balance, not sats held by the vault.
 * Only the contract owner can change the on-chain value. Gas is still paid in sats.
 */
export const MAX_PER_BUY_TOKENS = 9_000;
export const MAX_PER_DAY_TOKENS = 120_000;

export const CONTRACT_ADDRESS = "0xd703776b6914a698f58c5e0236c5c10997e050a3";

/** EVM address of the signet key that owns the contract and the token balance. */
export const ACCOUNT_ADDRESS = "0x1efb456c0c54a41d761d3969038887bd117bca70";

export const VAULT_ADDRESS = "tb1p57ysjvfu9ar9tlldvw00q7t3hcn5v6s6nh4wctcw22j9z5a7d4gqejgcyd";
