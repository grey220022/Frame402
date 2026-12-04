import { readFileSync } from "node:fs";
import * as bitcoin from "bitcoinjs-lib";
import { BIP32Factory } from "bip32";
import * as bip39 from "bip39";
import * as ecc from "tiny-secp256k1";
import {
  BitcoinCoreRpcClient,
  WalletAggregator,
  getWalletNetwork,
} from "@tachibtc/taurus-wallet-aggregator";
import { TachiClient } from "@tachibtc/tachi-sdk-ts";

bitcoin.initEccLib(ecc);
const bip32 = BIP32Factory(ecc);
const net = bitcoin.networks.testnet;
const mnemonic = readFileSync(new URL("../seed", import.meta.url), "utf8").trim();
const seed = bip39.mnemonicToSeedSync(mnemonic);
const root = bip32.fromSeed(seed, net);

function p2wpkh(path: string): string {
  const node = root.derivePath(path);
  return bitcoin.payments.p2wpkh({ pubkey: Buffer.from(node.publicKey), network: net }).address!;
}

function p2tr(path: string): { address: string; outputKey: string } {
  const node = root.derivePath(path);
  const pay = bitcoin.payments.p2tr({
    internalPubkey: Buffer.from(node.publicKey.subarray(1, 33)),
    network: net,
  });
  return { address: pay.address!, outputKey: Buffer.from(pay.pubkey!).toString("hex") };
}

async function utxoSum(base: string, address: string): Promise<string> {
  const url = `${base}/address/${address}/utxo`;
  const res = await fetch(url, { headers: { accept: "application/json" } });
  const text = await res.text();
  if (!res.ok) return `${res.status} ${text.slice(0, 120)}`;
  const body = JSON.parse(text) as Array<{ value: number }>;
  const sum = body.reduce((n, u) => n + u.value, 0);
  return `${sum} sats across ${body.length} utxos`;
}

const signet = getWalletNetwork("signet");
const rpc = new BitcoinCoreRpcClient({ url: signet.rpc.jsonRpc });
const wallet = WalletAggregator.fromMnemonic(mnemonic, { network: "signet", rpc, gapLimit: 20 }).addAccount({
  addressType: "p2wpkh",
});
console.log("p2wpkh receive", wallet.receiveAddress);
console.log("esplora", await utxoSum(signet.rpc.esplora!, wallet.receiveAddress));
console.log("mempool signet", await utxoSum("https://mempool.space/signet/api", wallet.receiveAddress));
console.log("mempool testnet4", await utxoSum("https://mempool.space/testnet4/api", wallet.receiveAddress));

try {
  await wallet.sync();
  console.log("wallet.sync", JSON.stringify(wallet.balance));
} catch (err) {
  console.log("wallet.sync failed", err instanceof Error ? err.message : err);
}

const tr = p2tr("m/86'/1'/0'/0/0");
console.log("p2tr", tr.address);
console.log("p2tr esplora", await utxoSum(signet.rpc.esplora!, tr.address));
console.log("p2tr mempool", await utxoSum("https://mempool.space/signet/api", tr.address));

const client = new TachiClient({ baseUrl: "https://rpc-signet.tachibtc.com" });
for (const who of [tr.outputKey, tr.address, wallet.receiveAddress]) {
  try {
    const bal = await client.getBalance(who);
    console.log("tachi", who.slice(0, 16) + "…", JSON.stringify(bal));
  } catch (err) {
    console.log("tachi fail", who.slice(0, 16) + "…", err instanceof Error ? err.message.slice(0, 180) : err);
  }
}

const extra = [
  p2wpkh("m/84'/0'/0'/0/0"),
  p2wpkh("m/84'/1'/0'/0/1"),
  p2tr("m/86'/0'/0'/0/0").address,
];
for (const address of extra) {
  console.log(address, await utxoSum("https://mempool.space/signet/api", address));
}
