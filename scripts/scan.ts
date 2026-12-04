import { readFileSync } from "node:fs";
import * as bitcoin from "bitcoinjs-lib";
import { BIP32Factory } from "bip32";
import * as bip39 from "bip39";
import * as ecc from "tiny-secp256k1";

bitcoin.initEccLib(ecc);
const bip32 = BIP32Factory(ecc);
const network = bitcoin.networks.testnet;

const mnemonic = readFileSync(new URL("../seed", import.meta.url), "utf8").trim();
if (!bip39.validateMnemonic(mnemonic)) {
  throw new Error("seed file is not a valid BIP-39 mnemonic");
}

const seed = bip39.mnemonicToSeedSync(mnemonic);
const root = bip32.fromSeed(seed, network);

type Row = { path: string; address: string; xonly: string };

function rows(): Row[] {
  const out: Row[] = [];
  const purposes: Array<{ purpose: 44 | 84 | 86; coin: 0 | 1; label: string }> = [
    { purpose: 84, coin: 1, label: "p2wpkh" },
    { purpose: 84, coin: 0, label: "p2wpkh" },
    { purpose: 86, coin: 1, label: "p2tr" },
    { purpose: 86, coin: 0, label: "p2tr" },
    { purpose: 44, coin: 1, label: "p2pkh" },
    { purpose: 44, coin: 0, label: "p2pkh" },
  ];

  for (const { purpose, coin, label } of purposes) {
    for (const change of [0, 1]) {
      for (let index = 0; index < (change === 0 ? 5 : 2); index++) {
        const path = `m/${purpose}'/${coin}'/0'/${change}/${index}`;
        const node = root.derivePath(path);
        const pubkey = Buffer.from(node.publicKey);
        const xonly = pubkey.subarray(1, 33).toString("hex");
        let address = "";
        if (label === "p2wpkh") {
          address = bitcoin.payments.p2wpkh({ pubkey, network }).address ?? "";
        } else if (label === "p2tr") {
          address = bitcoin.payments.p2tr({ internalPubkey: Buffer.from(pubkey.subarray(1, 33)), network }).address ?? "";
        } else {
          address = bitcoin.payments.p2pkh({ pubkey, network }).address ?? "";
        }
        out.push({ path: `${label} ${path}`, address, xonly });
      }
    }
  }
  return out;
}

async function esploraBalance(address: string): Promise<bigint | null> {
  const urls = [
    `https://mempool.space/signet/api/address/${address}`,
    `https://btc-signet.xverse.app/address/${address}`,
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const body = (await res.json()) as {
        chain_stats?: { funded_txo_sum: number; spent_txo_sum: number };
        mempool_stats?: { funded_txo_sum: number; spent_txo_sum: number };
      };
      const chain = BigInt(body.chain_stats?.funded_txo_sum ?? 0) - BigInt(body.chain_stats?.spent_txo_sum ?? 0);
      const mem = BigInt(body.mempool_stats?.funded_txo_sum ?? 0) - BigInt(body.mempool_stats?.spent_txo_sum ?? 0);
      return chain + mem;
    } catch {
      continue;
    }
  }
  return null;
}

async function tachiBalance(xonly: string): Promise<string> {
  try {
    const res = await fetch(`https://rpc-signet.tachibtc.com/tachi_balance?address=${xonly}`);
    if (!res.ok) return `tachi ${res.status}`;
    const body = (await res.json()) as { total?: number; available?: number; locked?: number };
    return `tachi total=${body.total ?? 0} available=${body.available ?? 0} locked=${body.locked ?? 0}`;
  } catch (err) {
    return `tachi error ${err instanceof Error ? err.message : err}`;
  }
}

const seen = new Set<string>();
for (const row of rows()) {
  if (seen.has(row.address)) continue;
  seen.add(row.address);
  const l1 = await esploraBalance(row.address);
  const tachi = await tachiBalance(row.xonly);
  if ((l1 ?? 0n) > 0n || !tachi.includes("total=0")) {
    console.log(`${row.path}`);
    console.log(`  ${row.address}`);
    console.log(`  l1=${l1 === null ? "unknown" : l1.toString()} sats`);
    console.log(`  ${tachi}`);
  }
}

console.log("scan done");
