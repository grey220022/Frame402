import { readFileSync, writeFileSync } from "node:fs";
import solc from "solc";
import { encodeDeployData, encodeFunctionData, decodeFunctionResult, type Hex } from "viem";
import { schnorr } from "@noble/curves/secp256k1.js";
import { Keystore, getWalletNetwork } from "@tachibtc/taurus-wallet-aggregator";
import { TachiClient, buildCallTx, buildDeployTx, evmAddressFromPubKey, evmTxHash, maxGasFeeSats, signEVMTx } from "@tachibtc/tachi-sdk-ts";

const RPC = "https://rpc-signet.tachibtc.com";
const MAX_PER_BUY = 10_000n;
const MAX_PER_DAY = 120_000n;
const STARTING_BALANCE = 30_000n;
const STATE_PATH = new URL("../deployments/signet.json", import.meta.url);
const source = readFileSync(new URL("../contracts/ProductVault.sol", import.meta.url), "utf8");

type State = {
  contract?: string;
  capDeployTx?: string;
  capPerBuy?: number;
  capPerDay?: number;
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
    const tx = await signEVMTx(
      "initCode" in build
        ? buildDeployTx({
            inputs: ids,
            outputs: [{ owner: pub, amount: total - maxFee }],
            pubKey: pub,
            nonce: await client.getEvmNonce(pub),
            gasLimit,
            gasPrice: 1n,
            initCode: build.initCode,
          })
        : buildCallTx({
            inputs: ids,
            outputs: [{ owner: pub, amount: total - maxFee }],
            pubKey: pub,
            nonce: await client.getEvmNonce(pub),
            gasLimit,
            gasPrice: 1n,
            to: build.to,
            data: build.data,
          }),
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
    return { hash, receipt };
  }

  const initCode = encodeDeployData({
    abi,
    bytecode,
    args: [MAX_PER_BUY, MAX_PER_DAY],
  });

  const deployed = await sendEvm({ initCode });
  const contract = deployed.receipt.contract_address!;
  const me = evmAddressFromPubKey(pub);
  const abiTyped = abi as readonly unknown[];

  const call = (functionName: string, args: readonly unknown[] = []) =>
    sendEvm({
      to: contract,
      data: encodeFunctionData({ abi: abiTyped, functionName, args }),
    });

  await call("listProduct", [2_000n, 20n]);
  await call("listProduct", [8_000n, 10n]);
  await call("listProduct", [50_000n, 5n]);
  await call("credit", [me, STARTING_BALANCE]);

  const balance = await client.evmCall({
    to: contract,
    data: encodeFunctionData({ abi: abiTyped, functionName: "balanceOf", args: [me] }),
  });
  const remaining = decodeFunctionResult({
    abi: abiTyped,
    functionName: "balanceOf",
    data: balance.return_data as Hex,
  });

  const state = JSON.parse(readFileSync(STATE_PATH, "utf8")) as State;
  state.contract = contract;
  state.capDeployTx = deployed.hash;
  state.capPerBuy = Number(MAX_PER_BUY);
  state.capPerDay = Number(MAX_PER_DAY);
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));

  console.log("contract", contract);
  console.log("deploy", deployed.hash);
  console.log("owner", me);
  console.log("balance", remaining.toString());
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
