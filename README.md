# AgentFlow:Autonomous Event-Driven Agent Economy on Mantle

An autonomous multi-agent DeFi system where an orchestrator detects mUSD deposits, stakes agents in MNT, waits for ZK finality, then dynamically hires specialized agents to optimize capital across Mantle DeFi protocols. Agents are paid from realized profit via x402 machine-to-machine payments, with MNT token incentives for performance.

---

## Quick start

```bash
cd agentflow
npm install
npx tsx src/index.ts        # run full demo
npx tsx test/system.test.ts # run 49 unit tests
```

---

## Architecture overview

The system has five integrated layers:

```text
┌──────────────┐     ┌──────────────────────┐     ┌────────────────┐
│ Wallet       │────▶│ Orchestrator Agent   │────▶│ ZK Finality    │
│ Monitor      │     │                      │     │ (SP1 Prover)   │
│ (mUSD)       │     │ • Event detection    │     └────────────────┘
└──────────────┘     │ • MNT Staking check  │
                     │ • Wave deployment    │
                     │ • ZK Profit Dist.    │
                     └──────┬───┬───┬───────┘
                            │   │   │
               ┌────────────┘   │   └────────────┐
               ▼                ▼                ▼
      ┌─────────────┐  ┌─────────────┐  ┌─────────────┐
      │ Analysis    │  │ Trading     │  │ Yield       │
      │ Agent       │  │ Agent       │  │ Agent       │
      │             │  │             │  │             │
      │ APY scan    │  │ Swap exec   │  │ Monitor     │
      │ Risk score  │  │ Slippage    │  │ Compound    │
      │ Alloc plan  │  │ MNT Gas     │  │ Rebalance   │
      └──────┬──────┘  └──────┬──────┘  └──────┬──────┘
             │                │                │
             └────────────────┴────────────────┘
                              │
                     ┌────────▼────────┐
                     │ Mantle DeFi     │
                     │ Protocols       │
                     │ (Merchant Moe,  │
                     │  INIT, AGNI)    │
                     └────────┬────────┘
                              │ yield
                     ┌────────▼────────┐
                     │ ZK Verified     │──────▶ x402 Payments
                     │ Profit Pool     │       (Dual Currency:
                     │                 │        mUSD + MNT)
                     └─────────────────┘
```

1. **Event detection** — wallet monitor detects mUSD deposits, emits block numbers and tx hashes for ZK tracking.

2. **ZK finality gating** — every autonomous action passes through an SP1 ZK proof gate. Mantle's OP Succinct provides 1-hour cryptographic finality. No action proceeds until the relevant transaction is proven on Ethereum L1.

3. **MNT token economics** — agents stake MNT before hiring (skin in the game). A portion of profit converts to MNT rewards. Poor performance triggers slashing. A governance treasury accumulates MNT for future voting.

4. **Gradual capital deployment** — capital deploys in two 30% waves with a 40% reserve that the orchestrator cannot touch. Each wave requires separate ZK finality confirmation.

5. **x402 profit distribution** — agents receive percentage-based compensation exclusively from zk-finalized profit. Payments carry SP1 proof IDs. No proof means no payment.

---

## Agent roles

**Orchestrator** — detects deposits, manages the 24-hour safety delay, decides which agents to hire, coordinates waves, triggers profit distribution, manages MNT gas reserve.

**Analysis** — scans 8 Mantle DeFi protocols (Merchant Moe, INIT Capital, Aave, AGNI, Lendle, Swapsicle, Range, Mantle LSP), evaluates APY/risk/liquidity, identifies MNT-specific yield opportunities, returns a ranked allocation plan. Requires `zkAttested=true`.

**Trading** — executes swaps with slippage protection, tracks MNT gas costs per trade, validates the deposit's ZK attestation before deploying any funds. Refuses execution without a valid SP1 proof.

**Yield** — monitors only zk-finalized positions, compounds rewards, detects APY drift, signals rebalancing, tracks MNT-specific rewards separately, reports both raw and zk-finalized profit.

---

## Smart contracts

Six modular Solidity contracts in `contracts/`:

| Contract | Purpose |
|----------|---------|
| `OrchestratorRegistry.sol` | Manages orchestrator instances, enforces scope limits, tracks MNT gas reserves |
| `AgentRegistry.sol` | Registers agents, tracks roles/reputation, records task completions |
| `AgentStaking.sol` | MNT staking with slashing, reward distribution, governance treasury |
| `CapitalVault.sol` | Holds user mUSD deposits, enforces 30/30/40 wave deployment, tracks MNT gas |
| `x402PaymentRouter.sol` | Routes profit-based mUSD+MNT payments, requires ZK proof ID per settlement |
| `ZkFinalityVerifier.sol` | On-chain SP1 proof verification, blocks state transitions until finalized |

All contracts use OpenZeppelin's AccessControl, Pausable, and ReentrancyGuard. Events are emitted for every state change.

---

## MNT token usage

MNT serves four functions in the system:

1. **Gas** — the orchestrator maintains a 50 MNT reserve for transaction fees. Gas consumption is tracked per wave and per deposit.

2. **Staking** — agents must stake MNT before being hired: analysis (50), trading (75), yield (75), orchestrator (100). Stakes are slashed 5% per failure; rewards accrue on good performance.

3. **Incentives** — 5% of each profit distribution is converted to MNT and distributed to agents proportionally. This aligns long-term agent incentives with the Mantle ecosystem.

4. **Governance** — 2% of each profit distribution is allocated to a governance treasury in MNT, enabling future participation in Mantle DAO voting.

---

## ZK finality

Mantle uses OP Succinct (Succinct SP1 zkVM) for ZK validity proofs. The system enforces 5 finality gates:

1. **Deposit confirmation** — deposit block must be zk-proven before the 24-hour timer starts
2. **Agent hiring** — finality re-verified before calling any agent
3. **Wave deployment** — deposit finality checked before each capital wave
4. **Trade confirmation** — each wave's trade transactions must be proven before monitoring begins
5. **Profit distribution** — the profit-bearing block must be proven before any x402 payment settles

Production timing is ~1 hour per proof. Demo mode compresses this to ~1.6 seconds.

---

## x402 payment logic

The x402 protocol (HTTP 402 Payment Required) handles all agent compensation:

```text
Orchestrator                  Agent Service               x402 Facilitator
    │                              │                           │
    │── POST /task (e.g. scan) ───▶│                           │
    │                              │                           │
    │◀── HTTP 402 ─────────────────│                           │
    │    terms: mUSD + MNT         │                           │
    │                              │                           │
    │── ZK Proof Val. (sp1_xyz) ──────────────────────────────▶│
    │                              │                           │
    │◀── Settlement receipt ───────────────────────────────────│
    │    txHash: 0xabc...          │                           │
    │    zkVerified: true          │                           │
    │                              │                           │
    │── POST /task + payment ─────▶│                           │
    │                              │── execute task            │
    │◀── HTTP 200 + results ───────│                           │
```

1. Agent responds with HTTP 402 + payment terms (amount, wallet, currency)
2. Orchestrator constructs a payment request with the SP1 proof ID
3. Facilitator validates the ZK proof, then settles on Mantle
4. Receipt returned with `zkVerified: true`

Payments are dual-currency: mUSD for primary profit shares, MNT for performance incentives.

---

## Security assumptions

- The 40% reserve is enforced at the smart contract level and cannot be accessed by the orchestrator
- Agent payments come exclusively from realized, zk-finalized profit
- No capital is deployed until the deposit transaction is cryptographically proven on L1
- Agent staking creates economic accountability — poor agents lose MNT
- The ZK finality verifier contract can block all state transitions if proofs are unavailable
- All contracts are pausable by the admin in case of emergency

---

## Project structure

```
contracts/                    # Solidity smart contracts (6 contracts)
src/
  agents/                     # Orchestrator, analysis, trading, yield
  payments/                   # x402 dual-currency payment service
  services/                   # Wallet monitor, ZK watcher, profit distributor
  staking/                    # MNT staking, slashing, governance
  types/                      # Shared TypeScript interfaces
  config.ts                   # All tunable parameters
  index.ts                    # Entry point
test/                         # 49 unit tests
docs/                         # Documentation
diagrams/                     # Architecture diagrams (SVG)
```

---

## Future improvements

- Connect to live Mantle RPC for real deposit detection
- Integrate Succinct prover network API for actual SP1 proof tracking
- Deploy smart contracts to Mantle testnet and Mainnet
- Deploy real email notification
- Add Telegram/Discord notification channel
- Implement agent marketplace for competitive hiring
- Add cross-chain bridging support for multi-L2 strategies
- Build dashboard frontend with real-time position monitoring

## AI TRANSPARENCY
This project was developed assisted by AI (Claude LLM and Chatgpt Pro). Here is how AI was used:
- System architecture - I proposed and designed the system architecture and AI helped with formatiing and generation of flow diagrams
- Smart Contracts - I proposed and designed the contracts and AI helped execute the codebase.
- Test Output - I wrote and specified the test output. AI helped generate the structure

---

## License

MIT
