import { readFileSync } from "node:fs";
import solc from "solc";
import { decodeFunctionResult, encodeFunctionData } from "viem";
import { TachiClient } from "@tachibtc/tachi-sdk-ts";

const source = readFileSync(new URL("../contracts/ProductVault.sol", import.meta.url), "utf8");
const output = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: "Solidity",
      sources: { "ProductVault.sol": { content: source } },
      settings: {
        evmVersion: "cancun",
        optimizer: { enabled: true, runs: 1 },
        outputSelection: { "*": { "*": ["abi"] } },
      },
    }),
  ),
) as { contracts: Record<string, Record<string, { abi: readonly unknown[] }>> };
const abi = output.contracts["ProductVault.sol"].ProductVault.abi;
const client = new TachiClient({ baseUrl: "https://rpc-signet.tachibtc.com" });
const to = "0x377ca3195f1a1d6853736dd2f75dbe21a3ba9bb1";
const me = "0x1efb456c0c54a41d761d3969038887bd117bca70";

async function call(fn: string, args?: readonly unknown[]) {
  const data = encodeFunctionData({ abi, functionName: fn, args });
  const res = await client.evmCall({ to, data });
  const decoded = res.status === 1 ? decodeFunctionResult({ abi, functionName: fn, data: res.return_data as `0x${string}` }) : res.error;
  console.log(fn, args?.map(String).join(",") ?? "", decoded);
}

await call("maxPerBuy");
await call("owner");
await call("nextId");
await call("balanceOf", [me]);
await call("products", [1n]);
await call("products", [2n]);
await call("products", [3n]);
const receipt = await client.getEvmReceipt("b4881c5c7fd06f66bf479e1dac46c71bea74dbe4d88734e2242b6d49880daa32");
console.log("buy receipt", receipt.status, receipt.gas_used, receipt.error ?? "");
