import path from "path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname),
  transpilePackages: ["@tachibtc/taurus-wallet-aggregator", "sats-connect"],
  serverExternalPackages: [
    "@noble/curves",
    "@tachibtc/tachi-sdk-ts",
    "@tachibtc/taurus-wallet-aggregator",
    "bitcoinjs-lib",
    "tiny-secp256k1",
  ],
};

export default nextConfig;
