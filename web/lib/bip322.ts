import { verifyBip322Signature } from "@tachibtc/taurus-wallet-aggregator/browser";

/** Verify a BIP-322 simple signature on Bitcoin Signet. */
export function verifySignetMessage(address: string, message: string, signatureBase64: string): boolean {
  const result = verifyBip322Signature(address, message, signatureBase64, "signet");
  return result.valid;
}
