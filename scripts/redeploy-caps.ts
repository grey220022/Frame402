import { readFileSync, writeFileSync } from "node:fs";
import solc from "solc";
import { encodeDeployData, encodeFunctionData, decodeFunctionResult, type Hex } from "viem";
import { schnorr } from "@noble/curves/secp256k1.js";
import { Keystore, getWalletNetwork } from "@tachibtc/taurus-wallet-aggregator";
import { TachiClient, buildCallTx, buildDeployTx, evmAddressFromPubKey, evmTxHash, maxGasFeeSats, signEVMTx } from "@tachibtc/tachi-sdk-ts";

const RPC = "https://rpc-signet.tachibtc.com";
const STATE_PATH = new URL("../deployments/signet.json", import.meta.url);
const source = readFileSync(new URL("../contracts/ProductVault.sol", import.meta.url), "utf8");

const AGENTS = [
  { name: "Scout", maxPerBuy: 5_000n, maxPerDay: 20_000n, topUp: 15_000n },
  { name: "Courier", maxPerBuy: 9_000n, maxPerDay: 120_000n, topUp: 30_000n },
  { name: "Steward", maxPerBuy: 3_000n, maxPerDay: 15_000n, topUp: 8_000n },
] as const;

const PRODUCTS = [
  { price: 1_500n, stock: 50n }, // Ember Still
  { price: 2_000n, stock: 50n }, // Lumen Still
  { price: 3_500n, stock: 40n }, // Atelier Print
  { price: 5_000n, stock: 40n }, // Papergrain
  { price: 7_000n, stock: 30n }, // Inkfield
  { price: 40_000n, stock: 10n }, // Platinum Still
  { price: 6_500n, stock: 30n }, // Clipforge
  { price: 8_000n, stock: 30n }, // Seedance 2.5
  { price: 12_000n, stock: 20n }, // Framecut
  { price: 50_000n, stock: 10n }, // Seedance 2.5 Ultra
] as const;

type State = {
  contract?: string;
  capDeployTx?: string;
  agents?: Array<{ id: number; name: string; maxPerBuy: number; maxPerDay: number; topUp: number }>;
};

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

async function main() {
  const { abi, bytecode } = compile();
  console.log("compiled ProductVault", bytecode.length, "hex chars");
  const mnemonic = readFileSync(new URL("../seed", import.meta.url), "utf8").trim();
  const signet = getWalletNetwork("signet");
  const keystore = Keystore.fromMnemonic(mnemonic, "", signet, "p2wpkh", 0);
  const node = keystore.signerFor(false, 0);
  if (!node.privateKey) throw new Error("missing private key");
  const secret = node.privateKey;
  const pub = Buffer.from(schnorr.getPublicKey(secret)).toString("hex");
  const signer = (sigHash: Uint8Array) => schnorr.sign(sigHash, secret);
  const client = new TachiClient({ baseUrl: RPC });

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
      "initCode" in build
        ? buildDeployTx({ ...common, initCode: build.initCode })
        : buildCallTx({ ...common, to: build.to, data: build.data }),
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
    return { hash, receipt };
  }

  const initCode = encodeDeployData({ abi, bytecode, args: [] });
  const deployed = await sendEvm({ initCode });
  const contract = deployed.receipt.contract_address!;
  const abiTyped = abi as readonly unknown[];
  const call = (functionName: string, args: readonly unknown[] = []) =>
    sendEvm({
      to: contract,
      data: encodeFunctionData({ abi: abiTyped, functionName, args }),
    });

  const createdAgents: State["agents"] = [];
  for (const agent of AGENTS) {
    await call("createAgent", [agent.maxPerBuy, agent.maxPerDay]);
    const id = createdAgents.length + 1;
    await call("topUp", [BigInt(id), agent.topUp]);
    createdAgents.push({
      id,
      name: agent.name,
      maxPerBuy: Number(agent.maxPerBuy),
      maxPerDay: Number(agent.maxPerDay),
      topUp: Number(agent.topUp),
    });
    console.log("agent", id, agent.name);
  }

  for (const product of PRODUCTS) {
    await call("listProduct", [product.price, product.stock]);
  }

  const balance = await client.evmCall({
    to: contract,
    data: encodeFunctionData({ abi: abiTyped, functionName: "agents", args: [1n] }),
  });
  console.log("agent1 raw", balance.return_data);

  const state = JSON.parse(readFileSync(STATE_PATH, "utf8")) as State;
  state.contract = contract;
  state.capDeployTx = deployed.hash;
  state.agents = createdAgents;
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));

  console.log("contract", contract);
  console.log("deploy", deployed.hash);
  console.log("owner", evmAddressFromPubKey(pub));
  console.log(
    "remaining agent1",
    decodeFunctionResult({
      abi: [
        {
          type: "function",
          name: "agents",
          stateMutability: "view",
          inputs: [{ name: "id", type: "uint256" }],
          outputs: [
            { name: "exists", type: "bool" },
            { name: "balance", type: "uint256" },
            { name: "maxPerBuy", type: "uint256" },
            { name: "maxPerDay", type: "uint256" },
            { name: "lastDay", type: "uint256" },
            { name: "spentToday", type: "uint256" },
          ],
        },
      ],
      functionName: "agents",
      data: balance.return_data as Hex,
    }),
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
