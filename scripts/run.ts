import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { readFileSync as read } from "node:fs";
import * as bitcoin from "bitcoinjs-lib";
import * as ecc from "tiny-secp256k1";
import solc from "solc";
import { encodeDeployData, encodeFunctionData, decodeFunctionResult, type Hex } from "viem";
import { schnorr } from "@noble/curves/secp256k1.js";
import {
  BitcoinCoreRpcClient,
  Keystore,
  WalletAggregator,
  getWalletNetwork,
} from "@tachibtc/taurus-wallet-aggregator";
import {
  TachiClient,
  buildCallTx,
  buildDeployTx,
  evmAddressFromPubKey,
  evmTxHash,
  maxGasFeeSats,
  signEVMTx,
} from "@tachibtc/tachi-sdk-ts";
import {
  buildTachiTxDeposit,
  broadcastTachiTx,
  createVault,
  getAccountNonce,
  registerVault,
  signTachiTx,
  verifyVaultP2tr,
  vtxoIdFromDeposit,
  waitForVtxoCommit,
  type Vault,
} from "@tachibtc/taurus-vault-core";

bitcoin.initEccLib(ecc);

const RPC = "https://rpc-signet.tachibtc.com";
const EXPECTED = "tb1qwzem0926jsrpmtnl8fxd3qg0xmxwcqadd5v5l4";
const PARENT = "a3454cdce155f5c31952207fea60efb2c31becf5724f151db157d6e41f8e459d";
const PARENT_VOUT = 0;
const PARENT_VALUE = 400_000;
const FEE = 400;
const DEPOSIT = PARENT_VALUE - FEE;
const MAX_PER_BUY = 10_000n;
const MAX_PER_DAY = 120_000n;
const STATE_PATH = new URL("../deployments/signet.json", import.meta.url);

type State = {
  vaultAddress?: string;
  userXOnly?: string;
  depositTxid?: string;
  depositHex?: string;
  depositAmount?: number;
  vtxoId?: string;
  vaultId?: string;
  contract?: string;
};

const source = readFileSync(new URL("../contracts/ProductVault.sol", import.meta.url), "utf8");

function loadState(): State {
  if (!existsSync(STATE_PATH)) return {};
  return JSON.parse(readFileSync(STATE_PATH, "utf8")) as State;
}

function saveState(state: State) {
  mkdirSync(new URL("../deployments/", import.meta.url), { recursive: true });
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
}

function compile() {
  const output = JSON.parse(
    solc.compile(
      JSON.stringify({
        language: "Solidity",
        sources: { "ProductVault.sol": { content: source } },
        settings: {
          evmVersion: "cancun",
          optimizer: { enabled: true, runs: 1 },
          outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
        },
      }),
    ),
  ) as {
    errors?: Array<{ severity: string; formattedMessage: string }>;
    contracts: Record<string, Record<string, { abi: unknown; evm: { bytecode: { object: string } } }>>;
  };
  const fatal = (output.errors ?? []).filter((e) => e.severity === "error");
  if (fatal.length) throw new Error(fatal.map((e) => e.formattedMessage).join("\n"));
  const compiled = output.contracts["ProductVault.sol"].ProductVault;
  return { abi: compiled.abi, bytecode: `0x${compiled.evm.bytecode.object}` as Hex };
}

async function relay(hex: string, label: string) {
  const esplora = await fetch("https://btc-signet.xverse.app/tx", {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: hex,
  });
  const esploraText = (await esplora.text()).slice(0, 200);
  console.log(`broadcast ${label} esplora`, esplora.status, esploraText);
  const mempool = await fetch("https://mempool.space/signet/api/tx", {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: hex,
  });
  const mempoolText = (await mempool.text()).slice(0, 200);
  console.log(`broadcast ${label} mempool`, mempool.status, mempoolText);
  const rpc = await fetch(`${RPC}/`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "1.0", id: "1", method: "sendrawtransaction", params: [hex] }),
  });
  const rpcText = (await rpc.text()).slice(0, 300);
  console.log(`broadcast ${label} tachi-rpc`, rpc.status, rpcText);
}

async function confirmed(txid: string): Promise<boolean> {
  const res = await fetch(`https://mempool.space/signet/api/tx/${txid}/status`);
  if (!res.ok) return false;
  const body = (await res.json()) as { confirmed: boolean; block_height?: number };
  if (body.confirmed) console.log(txid, "confirmed in", body.block_height);
  return body.confirmed;
}

async function waitForL1(txid: string) {
  for (let i = 0; i < 40; i++) {
    if (await confirmed(txid)) return;
    console.log(`waiting for ${txid.slice(0, 12)}… (${i + 1}/40)`);
    await new Promise((r) => setTimeout(r, 15_000));
  }
  throw new Error(`no L1 confirmation for ${txid} yet`);
}

async function main() {
  const { abi, bytecode } = compile();
  console.log("compiled ProductVault", bytecode.length, "hex chars");

  const mnemonic = read(new URL("../seed", import.meta.url), "utf8").trim();
  const signet = getWalletNetwork("signet");
  const rpc = new BitcoinCoreRpcClient({ url: signet.rpc.jsonRpc });
  const wallet = WalletAggregator.fromMnemonic(mnemonic, { network: "signet", rpc }).addAccount({
    addressType: "p2wpkh",
  });
  if (wallet.receiveAddress !== EXPECTED) {
    throw new Error(`derived ${wallet.receiveAddress}, expected ${EXPECTED}`);
  }

  const keystore = Keystore.fromMnemonic(mnemonic, "", signet, "p2wpkh", 0);
  const node = keystore.signerFor(false, 0);
  const secret = node.privateKey;
  if (!secret) throw new Error("missing private key");
  const pub = Buffer.from(schnorr.getPublicKey(secret)).toString("hex");
  const signer = (sigHash: Uint8Array) => schnorr.sign(sigHash, secret);
  const userSigner = {
    publicKey: Buffer.from(node.publicKey),
    sign: (hash: Buffer) => Buffer.from(node.sign(hash)),
    signSchnorr: (hash: Buffer) => Buffer.from(schnorr.sign(hash, secret)),
  };

  const state = loadState();
  let vault: Vault;
  if (state.vaultAddress) {
    vault = await createVault({
      network: "signet",
      userWallet: wallet,
      validators: { endpoint: `${RPC}/tachi_validators` },
    });
    verifyVaultP2tr(vault.p2tr);
    if (vault.p2tr.address !== state.vaultAddress) {
      throw new Error(`vault address changed from ${state.vaultAddress} to ${vault.p2tr.address}`);
    }
  } else {
    vault = await createVault({
      network: "signet",
      userWallet: wallet,
      validators: { endpoint: `${RPC}/tachi_validators` },
    });
    verifyVaultP2tr(vault.p2tr);
    state.vaultAddress = vault.p2tr.address;
    state.userXOnly = vault.userKey.xOnly.toString("hex");
    saveState(state);
  }
  console.log("vault", vault.p2tr.address);

  if (!state.depositHex) {
    const payment = bitcoin.payments.p2wpkh({
      pubkey: Buffer.from(node.publicKey),
      network: bitcoin.networks.testnet,
    });
    const psbt = new bitcoin.Psbt({ network: bitcoin.networks.testnet });
    psbt.addInput({
      hash: PARENT,
      index: PARENT_VOUT,
      witnessUtxo: { script: payment.output!, value: PARENT_VALUE },
    });
    psbt.addOutput({ address: vault.p2tr.address, value: DEPOSIT });
    psbt.signInput(0, userSigner);
    psbt.finalizeAllInputs();
    const tx = psbt.extractTransaction();
    state.depositHex = tx.toHex();
    state.depositTxid = tx.getId();
    state.depositAmount = DEPOSIT;
    saveState(state);
  }

  const parentHex = await (await fetch(`https://mempool.space/signet/api/tx/${PARENT}/hex`)).text();
  await relay(parentHex.trim(), "parent");
  await relay(state.depositHex!, "deposit");
  console.log("deposit tx", state.depositTxid, "amount", state.depositAmount);

  await waitForL1(state.depositTxid!);

  const client = new TachiClient({ baseUrl: RPC });
  const xonly = vault.userKey.xOnly;

  if (!state.vtxoId) {
    const nonce = await getAccountNonce(xonly, { baseUrl: RPC });
    const draft = buildTachiTxDeposit({
      userXOnly: xonly,
      amountSats: BigInt(state.depositAmount!),
      nonce,
      feeSats: 1n,
    });
    const signed = await signTachiTx(draft, userSigner);
    const vtxoId = vtxoIdFromDeposit(signed, 0);
    await broadcastTachiTx(signed, { url: `${RPC}/tachi_txBroadcastSync`, timeoutMs: 30_000 });
    await waitForVtxoCommit(vtxoId, { baseUrl: RPC, overallTimeoutMs: 90_000, pollIntervalMs: 1_500 });
    state.vtxoId = vtxoId.toString("hex");
    saveState(state);
    console.log("vtxo", state.vtxoId);
  }

  if (!state.vaultId) {
    const vtxo = Buffer.from(state.vtxoId!, "hex");
    const amount = BigInt(state.depositAmount!);
    const fee = 1n;
    const registered = await registerVault({
      vault,
      outpoint: {
        fundingTxid: Buffer.from(state.depositTxid!, "hex").reverse(),
        fundingVout: 0,
      },
      userSigner,
      inputs: [{ vtxoId: vtxo, valueSats: amount }],
      outputs: [{ owner: xonly, amount: amount - fee }],
      feeSats: fee,
      broadcast: { url: `${RPC}/tachi_txBroadcastSync`, timeoutMs: 30_000 },
      account: { baseUrl: RPC },
      confirm: { baseUrl: RPC, overallTimeoutMs: 90_000 },
    });
    state.vaultId = registered.vaultIdHex;
    saveState(state);
    console.log("vault id", state.vaultId, registered.commit?.state);
  }

  const initCode = encodeDeployData({
    abi,
    bytecode,
    args: [MAX_PER_BUY, MAX_PER_DAY],
  });

  async function spendable() {
    const { vtxos } = await client.getAddressVtxos(pub);
    const coins = vtxos.filter((v) => !v.spent && !v.locked);
    const total = coins.reduce((sum, v) => sum + BigInt(v.amount), 0n);
    return { ids: coins.map((v) => v.id), total };
  }

  async function sendEvm(build: { initCode: Hex } | { to: string; data: Hex }) {
    const from = evmAddressFromPubKey(pub);
    const simulated = await client.evmCall(
      "initCode" in build
        ? { from, data: build.initCode, gas: 1_000_000 }
        : { from, to: build.to, data: build.data, gas: 1_000_000 },
    );
    if (simulated.status !== 1) throw new Error(`simulation failed: ${simulated.error} (gas ${simulated.gas_used})`);
    const gasLimit = BigInt(Math.min(1_000_000, Math.ceil(simulated.gas_used * 1.2)));
    console.log("sim gas", simulated.gas_used, "limit", gasLimit.toString());
    const { ids, total } = await spendable();
    const maxFee = maxGasFeeSats({ gasLimit, gasPrice: 1n });
    if (total <= maxFee) throw new Error(`need more than ${maxFee} sats for gas, have ${total}`);
    const common = {
      inputs: ids,
      outputs: [{ owner: pub, amount: total - maxFee }],
      pubKey: pub,
      nonce: await client.getEvmNonce(pub),
      gasLimit,
      gasPrice: 1n,
    };
    const tx = await signEVMTx(
      "initCode" in build ? buildDeployTx({ ...common, initCode: build.initCode }) : buildCallTx({ ...common, ...build }),
      signer,
    );
    const sent = await client.sendEvmTx(tx);
    const check = sent.result as { code?: number; log?: string };
    if (check.code !== 0) throw new Error(`rejected: ${check.log}`);
    const hash = await evmTxHash(tx);
    let receipt;
    for (let i = 0; i < 60; i++) {
      try {
        receipt = await client.getEvmReceipt(hash);
        break;
      } catch (err) {
        const pending = err instanceof Error && err.message.includes("no evm receipt");
        if (!pending || i === 59) throw err;
        await new Promise((r) => setTimeout(r, 1_000));
      }
    }
    if (!receipt || receipt.status !== 1) throw new Error(receipt?.error ?? "missing receipt");
    console.log(`https://signet.tachibtcscan.com/tx/${hash}`);
    return receipt;
  }

  const me = evmAddressFromPubKey(pub);
  console.log("evm", me);
  if (!state.contract) {
    const deployed = await sendEvm({ initCode });
    state.contract = deployed.contract_address!;
    saveState(state);
  }
  const contract = state.contract;
  console.log("contract", contract);

  const abiTyped = abi as readonly unknown[];
  const list = async (price: bigint, stock: bigint) => {
    await sendEvm({
      to: contract,
      data: encodeFunctionData({
        abi: abiTyped,
        functionName: "listProduct",
        args: [price, stock],
      }),
    });
  };
  // Product prices are internal tokens, not sats taken from the vault.
  // 1 text-to-image 2_000, 2 text-to-video 8_000, 3 premium video 50_000 (over the 10_000 token cap)
  await list(2_000n, 20n);
  await list(8_000n, 10n);
  await list(50_000n, 5n);
  await sendEvm({
    to: contract,
    data: encodeFunctionData({
      abi: abiTyped,
      functionName: "credit",
      args: [me, 30_000n],
    }),
  });
  await sendEvm({
    to: contract,
    data: encodeFunctionData({ abi: abiTyped, functionName: "buy", args: [1n] }),
  });

  const rejected = await client.evmCall({
    from: me,
    to: contract,
    data: encodeFunctionData({ abi: abiTyped, functionName: "buy", args: [3n] }),
  });
  console.log("hoodie buy", rejected.status, rejected.error);

  const balance = await client.evmCall({
    to: contract,
    data: encodeFunctionData({ abi: abiTyped, functionName: "balanceOf", args: [me] }),
  });
  console.log(
    "remaining credit",
    decodeFunctionResult({ abi: abiTyped, functionName: "balanceOf", data: balance.return_data as Hex }),
  );
  console.log("done", JSON.stringify(state));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
