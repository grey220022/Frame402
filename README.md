# Frame402

An agent that buys text-to-image and text-to-video on Bitcoin. The user types a prompt. The agent finds the cheapest provider on a marketplace, pays with HTTP 402, and returns the image or video.

The agent never holds the money. The budget sits in a Tachi contract. A purchase above the spending cap reverts, and only the owner can change that cap. A prompt cannot talk the agent into raising the limit or draining the vault.

Built for the Tachi hackathon: an agentic app on Bitcoin Signet, with a deployed SatVM contract and a working end-to-end payment flow.

## Run locally

The site and the API are one Next.js app in `web/`. One process serves the page and the HTTP 402 backend, which is also how it deploys on Vercel.

Requires Node.js 20 or newer.

```bash
cd web
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The page and the API are the same Next.js process. Image and video are two tabs. Each one goes through HTTP 402, then a real signet transaction.

`/api/pay` is the wallet. It reads `../seed` and broadcasts `buy` on the deployed contract. `/api/generate` does not hold that key. It loads the transaction from Tachi, checks that the call is `buy` for the quoted product, and returns a frame only when the receipt status is success. One transaction can pay for one generation.

1. Choose **Text to image** or **Text to video**.
2. Enter a prompt and press generate. The agent picks the cheapest quote and receives `402 Payment Required`. Text to image buys product 1 for 2,000 tokens. Text to video buys product 2 for 8,000 tokens and plays the mocked **Seedance 2.5** storyboard. Both wait for a signet receipt. The token balance lives in the contract. Gas for the transaction is still a few sats from a VTXO.
3. On **Text to video**, press **Seedance 2.5 Ultra** (50,000 tokens, product 3). The node simulates `buy` and reverts with `OverCap`, so no transaction is broadcast and the model is not called.
4. Open **Account** at [http://localhost:3000/account](http://localhost:3000/account). It reads the contract: tokens still available, the per-buy cap, the daily cap, and how much the account already spent today.
5. Connect a browser wallet on **Account** and sign a cap update. Only the owner address can succeed; any other connected address is rejected.

Stop the dev server with Ctrl+C.

### Deploy on Vercel

The frontend and the Route Handler API deploy as one project.

1. Import this repository in Vercel.
2. Set **Root Directory** to `web`.
3. Framework preset: Next.js. Build command `npm run build`, output left as the Next.js default.
4. Leave `OWNER_KEY` unset so the cap cannot be changed from the deployed app. Broadcasting `buy` needs the signet seed, which stays in `../seed` on the machine you run locally. Do not put that seed in Vercel.

## Why this fits Tachi

Tachi is the agentic execution layer for Bitcoin. Frame402 uses the three pieces the prize is about.

| Tachi piece | What this project does with it |
| --- | --- |
| TAURUS vault | Self-custodial signet BTC. The user key from the wallet signs. The vault has no separate key that an agent could steal. |
| SatVM | The marketplace and the spending cap are a Solidity contract. Gas is paid in sats from VTXOs. |
| Guarded agent | The agent may call `buy`. It cannot change either cap. One real purchase landed. One over-cap purchase reverted. |

This sits on two of the published tracks at once:

- **A2A payments / x402.** The provider answers with HTTP 402 and a price. The agent pays, then the provider returns the image or video.
- **Guarded agentic actions.** The contract enforces a spending cap. The demo shows an allowed buy and a rejected buy.

## How a purchase works

1. The user submits a prompt in the client and chooses image or video.
2. The server asks registered providers for a quote. The agent keeps the cheapest offer that can serve that modality.
3. The chosen provider responds **402 Payment Required**, with the listing id and the price in contract tokens.
4. The wallet broadcasts `buy(id)`. The agent does not receive the tokens and it does not choose a new cap.
5. The provider loads that transaction from Tachi. A successful receipt whose call is `buy` for this listing settles the purchase, and the provider generates the asset.
6. If the price is over the cap, `buy` reverts with `OverCap` before a transaction is broadcast. There is no successful receipt, so the provider is not called.

```mermaid
sequenceDiagram
    participant User
    participant Client
    participant Agent
    participant Market as Frame402 contract
    participant Provider

    User->>Client: prompt, image or video
    Client->>Agent: find the cheapest provider
    Agent->>Provider: quote
    Provider-->>Agent: 402 Payment Required, price
    Agent->>Market: buy(listing)
    alt price <= cap and balance covers it
        Market-->>Agent: settled
        Agent->>Provider: paid receipt
        Provider-->>User: image or video
    else price > cap
        Market-->>Agent: revert OverCap
        Agent-->>User: refused, funds untouched
    end
```

## Who holds the money

Three roles, three different powers.

| Role | Holds sats? | Can raise the cap? | What it can do |
| --- | --- | --- | --- |
| User / owner | Yes. The vault's sats are theirs. The shop budget is a token balance in the contract. | Yes. `setMaxPerBuy` allows only `owner`. | Fund the vault, set the cap, credit a budget. |
| AI agent | No. | No. A non-owner call reverts with `Forbidden`. | Pick a provider and call `buy`. |
| Provider | Receives a sale only after `buy` succeeds. | No. | Quote a price and, once paid, generate the asset. |

A prompt-injection attack can ask the agent to "ignore the cap and pay 50,000 tokens." The agent can repeat that request. The contract still reverts. Changing either cap is not a tool the agent has.

Sats stay in the TAURUS vault on signet. Tachi's EVM does not custody native BTC, so a purchase does not transfer those sats. The contract keeps the shop budget as an internal token balance, and `buy` moves that balance. Gas for every call is still paid in sats from VTXOs, not from a key the agent stores.

## Contract

`contracts/ProductVault.sol` is the marketplace treasury.

- `maxPerBuy` is the per-purchase cap, in contract tokens. The live deployment uses **9,000 tokens** per purchase.
- `maxPerDay` is the daily cap, in contract tokens. The live deployment uses **120,000 tokens** per day.
- `listProduct(price, stock)` adds a provider offer. Only the owner can list.
- `credit(buyer, amount)` loads a spendable budget. Only the owner can credit.
- `buy(id)` pays for one offer. It reverts with `OverCap` when `price > maxPerBuy`, `OverDailyCap` when today's spend would cross `maxPerDay`, `Poor` when the budget is short, and `Empty` when the offer is missing or sold out.
- `setCaps`, `setMaxPerBuy`, and `setMaxPerDay` revert with `Forbidden` for every caller except `owner`.

The live caps are per purchase and per day. Those are the guards an agent hits on every 402 payment. A non-owner cannot rewrite either of them.

## Signet deployment

Network: Bitcoin Signet, Tachi chain `tachi-signet-1`, SatVM chain id `1413695561` (`0x54434849`).

| | |
| --- | --- |
| Contract | [`0xd703776b6914a698f58c5e0236c5c10997e050a3`](https://signet.tachibtcscan.com/address/0xd703776b6914a698f58c5e0236c5c10997e050a3) |
| Deploy | [`5b650b5a…4578ae`](https://signet.tachibtcscan.com/tx/5b650b5ac504480d78ce91f4314116e037ad0b4a79752ea3c04b3820664578ae) |
| TAURUS vault | `tb1p57ysjvfu9ar9tlldvw00q7t3hcn5v6s6nh4wctcw22j9z5a7d4gqejgcyd` |
| Vault ID | `0735d4fb1eb74f906f8e24db121f573a531cc1515acb21747129e8676e18a503` |
| Vault funding | [`a3728bc8…912b0c`](https://mempool.space/signet/tx/a3728bc865b58f6892e775658684414b7c9fe4064e001dae855a5ae676912b0c) — **399,600 sats**, confirmed in signet block 333701 |
| Per-buy cap | 9,000 tokens |
| Daily cap | 120,000 tokens |

The vault is a two-leaf Taproot output. Cooperative spend is the user plus the Tachi 5-of-7 validator set. Unilateral exit is the user alone after the CSV delay. There is no vault private key. The key path is disabled. The key that can spend is the user's own signet key.

## End-to-end proof

Three listings stand in for provider quotes. The agent buys the cheap one and is rejected on the expensive one.

| Listing | Quote | Within 9,000 token cap? | Result |
| --- | --- | --- | --- |
| 1 — text-to-image | 2,000 tokens | Yes | [`buy` succeeded](https://signet.tachibtcscan.com/tx/b4881c5c7fd06f66bf479e1dac46c71bea74dbe4d88734e2242b6d49880daa32). Stock went from 20 to 19. |
| 2 — text-to-video | 8,000 tokens | Yes | Listed. A later `buy` is allowed by the cap. |
| 3 — premium video | 50,000 tokens | No | `buy` reverted with `OverCap`. The provider is not paid. |

Both outcomes are on signet. The allowed action and the rejected action are the guarded-agent requirement.

## Layout

| Path | Role |
| --- | --- |
| `web/` | Next.js client and HTTP 402 API. This is the Vercel project root. |
| `web/app/page.tsx` | Prompt box, image/video switch, quote list, result |
| `web/app/account/page.tsx` | Token balance, today's spend, both live caps, and the owner-only cap controls |
| `web/app/account/account-client.tsx` | Browser wallet connect, owner signature, and cap update form |
| `web/app/api/pay/route.ts` | Wallet: simulate `buy`, broadcast it on signet, wait for the receipt |
| `web/app/api/generate/route.ts` | 402 challenge, then accept the frame only after the chain receipt succeeds |
| `web/lib/chain.ts` | Decode the Tachi transaction and read `buy` plus the receipt |
| `web/app/api/cap/route.ts` | Owner-only cap change. Verifies the connected wallet signature before broadcasting `setCaps`. |
| `web/lib/generate.ts` | Mock Seedance 2.5 (video) and still-image generator |
| `contracts/ProductVault.sol` | On-chain treasury and spending cap |
| `scripts/run.ts` | Compile, fund the vault, deploy, list offers, `buy`, and show the rejected call |
| `deployments/signet.json` | Vault, VTXO, and contract addresses from the signet run |

The client sends the prompt. The Next.js API collects provider quotes and speaks 402. The provider then asks Tachi for the transaction and will not generate until the receipt shows `buy` succeeded.

## Run the signet flow

The deploy script reads a BIP-39 seed from `./seed` and talks to `https://rpc-signet.tachibtc.com`. Do not commit the seed.

```bash
npm install
npx tsx scripts/redeploy-caps.ts
```

The redeploy script uses the existing vault and free VTXOs to deploy a fresh contract with both caps, list the three products, and credit 30,000 tokens to the owner account.
