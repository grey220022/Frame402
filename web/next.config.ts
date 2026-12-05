import path from "path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname),
  // Client must transpile the browser entry; keep it OUT of serverExternalPackages
  // (Next forbids the same package in both lists).
  transpilePackages: ["@tachibtc/taurus-wallet-aggregator", "sats-connect"],
  serverExternalPackages: ["@noble/curves", "@tachibtc/tachi-sdk-ts", "bitcoinjs-lib", "tiny-secp256k1"],
};

export default nextConfig;
