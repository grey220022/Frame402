# Frame402

An agent marketplace that buys text-to-image and text-to-video on Bitcoin. The user picks an agent and a prompt. That agent finds the cheapest provider, pays with HTTP 402, and returns a mock frame after the Tachi receipt succeeds.

Each agent has its own token balance, per-buy cap, and daily cap on a SatVM contract. Top-up is 1 sat claimed → 1 token credited. A purchase above an agent's cap reverts, and only the owner can change caps or top up.

Built for the Tachi hackathon: an agentic app on Bitcoin Signet, with a deployed SatVM contract and a working end-to-end payment flow.

## Run locally

The site and the API are one Next.js app in `web/`. One process serves the page and the HTTP 402 backend, which is also how it deploys on Vercel.

Requires Node.js 20 or newer.

```bash
cd web
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The page and the API are the same Next.js process.

`/api/pay` is the wallet. It reads `../seed` and broadcasts `buy(agentId, productId)` on the deployed contract. `/api/generate` does not hold that key. It loads the transaction from Tachi, checks that the call is `buy` for the chosen agent and product, and returns a mock frame only when the receipt status is success. One transaction can pay for one generation.

1. In **Studio**, pick a paying agent (agent1 / agent2 / agent3), then **Text to image** or **Text to video**.
2. Enter a prompt and press generate. The agent picks the cheapest provider quote and receives `402 Payment Required`. Image providers start at 1,500 tokens (provider1). Video providers start at 6,500 tokens (provider7). Both wait for a signet receipt.
3. Press a premium listing that sits over that agent's per-buy cap. The node simulates `buy` and reverts with `OverCap`, so no transaction is broadcast.
4. Open **Agents** at [http://localhost:3000/agents](http://localhost:3000/agents). Choose which agent you are inspecting. It reads that agent's tokens, caps, and today's spend from the contract.
5. On **Agents**, install and connect **[Taurus Vault](https://chromewebstore.google.com/detail/taurus-vault/jelaccmjgipfegedpbdlgmmhikjhmnlo)** (`window.tachi` — same extension Remix uses, not MetaMask/Xverse). Top up and cap updates are approved in the extension via `signEvmTx`. Cap changes still revert on-chain unless the connected key is the contract owner.

Stop the dev server with Ctrl+C.

### Deploy on Vercel

The frontend and the Route Handler API deploy as one project. Repo: [grey220022/Frame402](https://github.com/grey220022/Frame402).

1. Open [vercel.com/new](https://vercel.com/new) and import `grey220022/Frame402`.
2. Set **Root Directory** to `web` (important — the Next app is not at the repo root).
3. Framework preset: Next.js. Build command `npm run build`, Install `npm install`. Leave output as default.
4. Deploy. No env vars are required for the static Studio / Agents UI and chain reads.
5. **Do not upload `seed`.** Studio `/api/pay` (server-side buy broadcast) needs the local seed; on Vercel that route will fail without it. Agents top-up / cap updates go through the **Taurus Vault** extension in the browser and do not need the seed on Vercel.

CLI alternative (from your machine, after `vercel login`):

```bash
cd web
vercel --prod
```

## Why this fits Tachi

Tachi is the agentic execution layer for Bitcoin. Frame402 uses the three pieces the prize is about.

| Tachi piece | What this project does with it |
| --- | --- |
| TAURUS vault | Self-custodial signet BTC. The user key from the wallet signs. The vault has no separate key that an agent could steal. |
| SatVM | Agents, balances, caps, and the marketplace are a Solidity contract. Gas is paid in sats from VTXOs. |
| Guarded agent | An agent may call `buy` against its own purse. It cannot change caps or top itself up. Over-cap purchases revert. |

This sits on two of the published tracks at once:

- **A2A payments / x402.** The provider answers with HTTP 402 and a price. The agent pays, then the provider returns the image or video.
- **Guarded agentic actions.** The contract enforces per-agent spending caps. The demo shows an allowed buy and a rejected buy.

## How a purchase works

1. The user picks an agent and submits a prompt (image or video).
2. The server asks registered providers for a quote. The agent keeps the cheapest offer that can serve that modality.
3. The chosen provider responds **402 Payment Required**, with the listing id, agent id, and the price in contract tokens.
4. The wallet broadcasts `buy(agentId, productId)`. The agent does not receive the tokens and it does not choose a new cap.
5. The provider loads that transaction from Tachi. A successful receipt whose call is `buy` for this agent and listing settles the purchase, and the provider returns a random mock frame from `web/public/mock/`.
6. If the price is over that agent's cap, or the agent is short on tokens, `buy` reverts before a transaction is broadcast.

```mermaid
sequenceDiagram
    participant User
    participant Client
    participant Agent
    participant Market as Frame402 contract
    participant Provider

    User->>Client: agent, prompt, image or video
    Client->>Agent: find the cheapest provider
    Agent->>Provider: quote
    Provider-->>Agent: 402 Payment Required, price
    Agent->>Market: buy(agentId, listing)
    alt price <= agent caps and balance covers it
        Market-->>Agent: settled
        Agent->>Provider: paid receipt
        Provider-->>User: mock image or video
    else over cap or poor
        Market-->>Agent: revert
        Agent-->>User: refused, funds untouched
    end
```

## Who holds the money

Three roles, three different powers.

| Role | Holds sats? | Can raise caps / top up? | What it can do |
| --- | --- | --- | --- |
| User / owner | Yes. The vault's sats are theirs. Shop budgets are per-agent token balances in the contract. | Caps: owner only (`setAgentCaps`). Top-up: anyone (`topUp`). | Fund the vault, set caps, top up agents. |
| AI agent | No. | No. Cap changes revert with `Forbidden`. | Pick a provider and call `buy` against its own balance. |
| Provider | Receives a sale only after `buy` succeeds. | No. | Quote a price and, once paid, return a mock asset. |

A prompt-injection attack can ask the agent to "ignore the cap and pay 50,000 tokens." The agent can repeat that request. The contract still reverts. Changing caps or topping up is not a tool the agent has.

Sats stay in the TAURUS vault on signet. Tachi's EVM does not custody native BTC, so a purchase does not transfer those sats. The contract keeps each agent's shop budget as an internal token balance, and `buy` moves that balance. Gas for every call is still paid in sats from VTXOs.

## Contract

`contracts/ProductVault.sol` is the multi-agent marketplace treasury.

- `createAgent(maxPerBuy, maxPerDay)` registers an agent with empty balance. Owner only.
- `topUp(agentId, sats)` credits the same number of tokens onto that agent. Demo 1:1 sats→tokens. Anyone may call it.
- `setAgentCaps(agentId, maxPerBuy, maxPerDay)` rewrites that agent's ceilings. Owner only.
- `listProduct(price, stock)` adds a provider offer. Owner only.
- `buy(agentId, productId)` pays for one offer from that agent's purse. Reverts with `OverCap`, `OverDailyCap`, `Poor`, `Empty`, or `UnknownAgent`.

Seeded agents on the live deploy:

| Agent | Per-buy | Daily | Starting tokens |
| --- | --- | --- | --- |
| 1 agent1 | 5,000 | 20,000 | 15,000 |
| 2 agent2 | 9,000 | 120,000 | 30,000 |
| 3 agent3 | 3,000 | 15,000 | 8,000 |

Providers (cheapest first per modality):

| Product | Name | Tokens | Modality |
| --- | --- | --- | --- |
| 1 | provider1 | 1,500 | image |
| 2 | provider2 | 2,000 | image |
| 3 | provider3 | 3,500 | image |
| 4 | provider4 | 5,000 | image |
| 5 | provider5 | 7,000 | image |
| 6 | provider6 | 40,000 | image |
| 7 | provider7 | 6,500 | video |
| 8 | provider8 | 8,000 | video |
| 9 | provider9 | 12,000 | video |
| 10 | provider10 | 50,000 | video |

## Signet deployment

Network: Bitcoin Signet, Tachi chain `tachi-signet-1`, SatVM chain id `1413695561` (`0x54434849`).

| | |
| --- | --- |
| Contract | [`0x758fa66d2d557f950d74f1a5ca9f19afd2f55755`](https://signet.tachibtcscan.com/address/0x758fa66d2d557f950d74f1a5ca9f19afd2f55755) |
| Deploy | [`82b4fb2196…69626`](https://signet.tachibtcscan.com/tx/82b4fb21962b9a47d0c9649aee3dfcc83741379bc495463c20bcf2ff38669626) |
| Owner | `0x1efb456c0c54a41d761d3969038887bd117bca70` |
| TAURUS vault | `tb1p57ysjvfu9ar9tlldvw00q7t3hcn5v6s6nh4wctcw22j9z5a7d4gqejgcyd` |
| Vault ID | `0735d4fb1eb74f906f8e24db121f573a531cc1515acb21747129e8676e18a503` |
| Vault funding | [`a3728bc8…912b0c`](https://mempool.space/signet/tx/a3728bc865b58f6892e775658684414b7c9fe4064e001dae855a5ae676912b0c) — **399,600 sats**, confirmed in signet block 333701 |

The vault is a two-leaf Taproot output. Cooperative spend is the user plus the Tachi 5-of-7 validator set. Unilateral exit is the user alone after the CSV delay. There is no vault private key. The key path is disabled. The key that can spend is the user's own signet key.

## Layout

| Path | Role |
| --- | --- |
| `web/` | Next.js client and HTTP 402 API. This is the Vercel project root. |
| `web/app/page.tsx` | Agent picker, prompt box, image/video switch, quote list, result |
| `web/app/agents/page.tsx` | Per-agent balance, caps, today's spend |
| `web/app/agents/agents-client.tsx` | Wallet connect, top-up, owner-only cap form |
| `web/app/api/pay/route.ts` | Wallet: simulate `buy(agentId, productId)`, broadcast, wait for receipt |
| `web/app/api/generate/route.ts` | 402 challenge, then accept the frame only after the chain receipt succeeds |
| `web/app/api/topup/route.ts` | Owner-signed top-up: sats → tokens 1:1 |
| `web/app/api/cap/route.ts` | Owner-signed `setAgentCaps` |
| `web/lib/agents.ts` | Fixed agent1 / agent2 / agent3 roster |
| `web/lib/market.ts` | Multi-provider listings; cheapest-by-default |
| `web/lib/generate.ts` | Random mock still / video from `public/mock/` |
| `contracts/ProductVault.sol` | Multi-agent treasury, caps, topUp, buy |
| `scripts/redeploy-caps.ts` | Compile, deploy, create agents, top up, list products |
| `deployments/signet.json` | Vault, VTXO, and contract addresses from the signet run |

## Run the signet flow

The deploy script reads a BIP-39 seed from `./seed` and talks to `https://rpc-signet.tachibtc.com`. Do not commit the seed.

```bash
npm install
npm run deploy
```

The redeploy script uses the existing vault and free VTXOs to deploy a fresh multi-agent contract, create three agents, top them up, and list ten provider products.
