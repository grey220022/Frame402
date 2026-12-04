import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import * as bitcoin from "bitcoinjs-lib";
import * as ecc from "tiny-secp256k1";
import { schnorr } from "@noble/curves/secp256k1.js";
import { Keystore, getWalletNetwork } from "@tachibtc/taurus-wallet-aggregator";
import {
  buildCallTx,
  evmAddressFromPubKey,
  evmTxHash,
  maxGasFeeSats,
  signEVMTx,
} from "@tachibtc/tachi-sdk-ts";
import { encodeFunctionData, type Hex } from "viem";
import { explainRevert, PaymentError, tachi } from "./chain";
import { serialize } from "./mutex";
import { CONTRACT_ADDRESS } from "./policy";
import { VAULT_ABI } from "./vaultAbi";

bitcoin.initEccLib(ecc);

type Identity = {
  pub: string;
  from: string;
  signer: (sigHash: Uint8Array) => Uint8Array;
};

let identity: Identity | null = null;

function loadIdentity(): Identity {
  if (identity) return identity;
  const seedPath = [path.resolve(process.cwd(), "seed"), path.resolve(process.cwd(), "..", "seed")].find((candidate) =>
    existsSync(candidate),
  );
  if (!seedPath) {
    throw new PaymentError("Signet wallet is not on this server, so it cannot broadcast buy().", 503);
  }
  const mnemonic = readFileSync(seedPath, "utf8").trim();
  const signet = getWalletNetwork("signet");
  const keystore = Keystore.fromMnemonic(mnemonic, "", signet, "p2wpkh", 0);
  const node = keystore.signerFor(false, 0);
  if (!node.privateKey) throw new PaymentError("Signet key could not be derived.", 503);
  const secret = Uint8Array.from(node.privateKey);
  const pub = Buffer.from(schnorr.getPublicKey(secret)).toString("hex");
  identity = {
    pub,
    from: evmAddressFromPubKey(pub),
    signer: (sigHash) => schnorr.sign(sigHash, secret),
  };
  return identity;
}

/**
 * Owner wallet. Broadcasts `buy(productId)` and waits for a successful receipt.
 * A revert is reported from the node simulation and is not broadcast.
 * `/api/generate` never imports this module.
 */
export function broadcastBuy(productId: number): Promise<{ txHash: string }> {
  return serialize(async () => {
    const id = loadIdentity();
    const data = encodeFunctionData({
      abi: VAULT_ABI,
      functionName: "buy",
      args: [BigInt(productId)],
    });
    const simulated = await tachi.evmCall({
      from: id.from,
      to: CONTRACT_ADDRESS,
      data,
      gas: 1_000_000,
    });
    if (simulated.status !== 1) {
      const reason = explainRevert(simulated.return_data);
      throw new PaymentError(
        reason === "OverCap"
          ? "The contract reverted with OverCap. No transaction was broadcast."
          : `The contract reverted with ${reason}. No transaction was broadcast.`,
        403,
      );
    }

    const gasLimit = BigInt(Math.min(1_000_000, Math.ceil(simulated.gas_used * 1.2)));
    const { vtxos } = await tachi.getAddressVtxos(id.pub);
    const coins = vtxos.filter((vtxo) => !vtxo.spent && !vtxo.locked);
    const total = coins.reduce((sum, vtxo) => sum + BigInt(vtxo.amount), BigInt(0));
    const maxFee = maxGasFeeSats({ gasLimit, gasPrice: BigInt(1) });
    if (total <= maxFee) {
      throw new PaymentError(`Not enough free VTXO balance for gas. Have ${total} sats, need more than ${maxFee}.`, 503);
    }

    const tx = await signEVMTx(
      buildCallTx({
        inputs: coins.map((vtxo) => vtxo.id),
        outputs: [{ owner: id.pub, amount: total - maxFee }],
        pubKey: id.pub,
        nonce: await tachi.getEvmNonce(id.pub),
        gasLimit,
        gasPrice: BigInt(1),
        to: CONTRACT_ADDRESS,
        data: data as Hex,
      }),
      id.signer,
    );
    const sent = await tachi.sendEvmTx(tx);
    const check = sent.result as { code?: number; log?: string };
    if (check.code !== 0) throw new PaymentError(check.log || "Tachi rejected the transaction.", 502);
    const txHash = await evmTxHash(tx);

    for (let attempt = 0; attempt < 45; attempt++) {
      try {
        const receipt = await tachi.getEvmReceipt(txHash);
        if (receipt.status !== 1) {
          throw new PaymentError(`Receipt status 0: ${explainRevert(receipt.return_data)}.`, 403);
        }
        return { txHash };
      } catch (error) {
        if (error instanceof PaymentError) throw error;
        const pending = error instanceof Error && error.message.includes("no evm receipt");
        if (!pending || attempt === 44) {
          throw new PaymentError("Transaction was broadcast but the receipt did not arrive.", 502);
        }
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }
    throw new PaymentError("Transaction was broadcast but the receipt did not arrive.", 502);
  });
}

/**
 * Owner-only cap update. The caller identity is checked separately by the API
 * route; this function only signs and broadcasts the contract call.
 */
export function broadcastCapUpdate(perBuyCap: number, perDayCap: number): Promise<{ txHash: string }> {
  return serialize(async () => {
    const id = loadIdentity();
    const data = encodeFunctionData({
      abi: VAULT_ABI,
      functionName: "setCaps",
      args: [BigInt(perBuyCap), BigInt(perDayCap)],
    });
    const simulated = await tachi.evmCall({
      from: id.from,
      to: CONTRACT_ADDRESS,
      data,
      gas: 1_000_000,
    });
    if (simulated.status !== 1) {
      throw new PaymentError(`The contract reverted with ${explainRevert(simulated.return_data)}.`, 403);
    }

    const gasLimit = BigInt(Math.min(1_000_000, Math.ceil(simulated.gas_used * 1.2)));
    const { vtxos } = await tachi.getAddressVtxos(id.pub);
    const coins = vtxos.filter((vtxo) => !vtxo.spent && !vtxo.locked);
    const total = coins.reduce((sum, vtxo) => sum + BigInt(vtxo.amount), BigInt(0));
    const maxFee = maxGasFeeSats({ gasLimit, gasPrice: BigInt(1) });
    if (total <= maxFee) {
      throw new PaymentError(`Not enough free VTXO balance for gas. Have ${total} sats, need more than ${maxFee}.`, 503);
    }

    const tx = await signEVMTx(
      buildCallTx({
        inputs: coins.map((vtxo) => vtxo.id),
        outputs: [{ owner: id.pub, amount: total - maxFee }],
        pubKey: id.pub,
        nonce: await tachi.getEvmNonce(id.pub),
        gasLimit,
        gasPrice: BigInt(1),
        to: CONTRACT_ADDRESS,
        data: data as Hex,
      }),
      id.signer,
    );
    const sent = await tachi.sendEvmTx(tx);
    const check = sent.result as { code?: number; log?: string };
    if (check.code !== 0) throw new PaymentError(check.log || "Tachi rejected the transaction.", 502);
    const txHash = await evmTxHash(tx);

    for (let attempt = 0; attempt < 45; attempt++) {
      try {
        const receipt = await tachi.getEvmReceipt(txHash);
        if (receipt.status !== 1) {
          throw new PaymentError(`Receipt status 0: ${explainRevert(receipt.return_data)}.`, 403);
        }
        return { txHash };
      } catch (error) {
        if (error instanceof PaymentError) throw error;
        const pending = error instanceof Error && error.message.includes("no evm receipt");
        if (!pending || attempt === 44) {
          throw new PaymentError("Transaction was broadcast but the receipt did not arrive.", 502);
        }
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }
    throw new PaymentError("Transaction was broadcast but the receipt did not arrive.", 502);
  });
}
