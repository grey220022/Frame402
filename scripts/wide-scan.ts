import { readFileSync } from "node:fs";
import * as bitcoin from "bitcoinjs-lib";
import { BIP32Factory } from "bip32";
import * as bip39 from "bip39";
import * as ecc from "tiny-secp256k1";

bitcoin.initEccLib(ecc);
const bip32 = BIP32Factory(ecc);
const net = bitcoin.networks.testnet;
const mnemonic = readFileSync(new URL("../seed", import.meta.url), "utf8").trim();
const root = bip32.fromSeed(bip39.mnemonicToSeedSync(mnemonic), net);

function addressFor(purpose: 44 | 49 | 84 | 86, coin: 0 | 1, index: number): string {
  const node = root.derivePath(`m/${purpose}'/${coin}'/0'/${0}/${index}`);
  const pubkey = Buffer.from(node.publicKey);
  if (purpose === 84) return bitcoin.payments.p2wpkh({ pubkey, network: net }).address!;
  if (purpose === 86) {
    return bitcoin.payments.p2tr({ internalPubkey: Buffer.from(pubkey.subarray(1, 33)), network: net }).address!;
  }
  if (purpose === 49) {
    const redeem = bitcoin.payments.p2wpkh({ pubkey, network: net });
    return bitcoin.payments.p2sh({ redeem, network: net }).address!;
  }
  return bitcoin.payments.p2pkh({ pubkey, network: net }).address!;
}

let hits = 0;
for (const purpose of [84, 86, 44, 49] as const) {
  for (const coin of [1, 0] as const) {
    for (const index of [0, 1]) {
      const address = addressFor(purpose, coin, index);
      const res = await fetch(`https://mempool.space/signet/api/address/${address}`);
      const body = (await res.json()) as {
        chain_stats: { funded_txo_sum: number; tx_count: number };
        mempool_stats: { funded_txo_sum: number; tx_count: number };
      };
      const txs = body.chain_stats.tx_count + body.mempool_stats.tx_count;
      const funded = body.chain_stats.funded_txo_sum + body.mempool_stats.funded_txo_sum;
      if (txs > 0 || funded > 0) {
        hits++;
        console.log(`HIT m/${purpose}'/${coin}'/0'/0/${index} ${address} txs=${txs} funded=${funded}`);
      } else {
        console.log(`empty m/${purpose}'/${coin}'/0'/0/${index} ${address}`);
      }
    }
  }
}
console.log(hits === 0 ? "no signet history on these paths" : `${hits} paths with history`);
