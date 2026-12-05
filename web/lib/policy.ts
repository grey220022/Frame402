export const CONTRACT_ADDRESS = "0x758fa66d2d557f950d74f1a5ca9f19afd2f55755";

/** EVM address of the signet key that owns the contract. */
export const ACCOUNT_ADDRESS = "0x1efb456c0c54a41d761d3969038887bd117bca70";

/**
 * Bitcoin payment address of the contract owner seed (p2wpkh on signet).
 * Cap updates require a BIP-322 signature from this address (Xverse / Taurus).
 */
export const OWNER_BITCOIN_ADDRESS = "tb1qwzem0926jsrpmtnl8fxd3qg0xmxwcqadd5v5l4";

export const VAULT_ADDRESS = "tb1p57ysjvfu9ar9tlldvw00q7t3hcn5v6s6nh4wctcw22j9z5a7d4gqejgcyd";

/** Fallback ceilings shown before the chain answer arrives. */
export const MAX_PER_BUY_TOKENS = 9_000;
export const MAX_PER_DAY_TOKENS = 120_000;
