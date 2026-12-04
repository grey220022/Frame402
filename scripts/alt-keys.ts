import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import * as bitcoin from "bitcoinjs-lib";
import { BIP32Factory } from "bip32";
import * as bip39 from "bip39";
import * as ecc from "tiny-secp256k1";
import { schnorr } from "@noble/curves/secp256k1.js";
import { TachiClient } from "@tachibtc/tachi-sdk-ts";

bitcoin.initEccLib(ecc);
const bip32 = BIP32Factory(ecc);
const mnemonic = readFileSync(new URL("../seed", import.meta.url), "utf8").trim();
const seed = bip39.mnemonicToSeedSync(mnemonic);
const client = new TachiClient({ baseUrl: "https://rpc-signet.tachibtc.com" });

function xonlyOf(priv: Uint8Array): string {
  return Buffer.from(schnorr.getPublicKey(priv)).toString("hex");
}

const candidates: Array<{ name: string; priv: Uint8Array }> = [
  { name: "bip39-seed-32", priv: seed.subarray(0, 32) },
  { name: "sha256-mnemonic", priv: createHash("sha256").update(mnemonic).digest() },
];

const root = bip32.fromSeed(seed);
for (const path of ["m/86'/1'/0'/0/0", "m/84'/1'/0'/0/0", "m/0/0"]) {
  const node = root.derivePath(path);
  candidates.push({ name: path, priv: node.privateKey! });
}

for (const { name, priv } of candidates) {
  const pub = xonlyOf(priv);
  const bal = await client.getBalance(pub);
  console.log(name, bal.balance_sat, pub.slice(0, 8));
}

async function history(base: string, address: string) {
  const res = await fetch(`${base}/address/${address}`);
  const body = (await res.json()) as { chain_stats: { tx_count: number; funded_txo_sum: number } };
  console.log(base.includes("testnet4") ? "testnet4" : base.includes("testnet") ? "testnet3" : "mainnet", address, body.chain_stats);
}

const main = bitcoin.networks.bitcoin;
const test = bitcoin.networks.testnet;
const mainRoot = bip32.fromSeed(seed, main);
const testRoot = bip32.fromSeed(seed, test);
const mainNode = mainRoot.derivePath("m/84'/0'/0'/0/0");
const mainTr = mainRoot.derivePath("m/86'/0'/0'/0/0");
const mainAddr = bitcoin.payments.p2wpkh({ pubkey: Buffer.from(mainNode.publicKey), network: main }).address!;
const mainTrAddr = bitcoin.payments.p2tr({
  internalPubkey: Buffer.from(mainTr.publicKey.subarray(1, 33)),
  network: main,
}).address!;
const tb = bitcoin.payments.p2wpkh({
  pubkey: Buffer.from(testRoot.derivePath("m/84'/1'/0'/0/0").publicKey),
  network: test,
}).address!;

await history("https://mempool.space/api", mainAddr);
await history("https://mempool.space/api", mainTrAddr);
await history("https://mempool.space/testnet/api", tb);
await history("https://mempool.space/testnet4/api", tb);
