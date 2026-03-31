// ============================================================================
// config.ts — Production configuration with MNT token economics
// ============================================================================

import { SystemConfig } from "./types";

const DEMO_MODE = true;

const config: SystemConfig = {
  safetyDelayMs: DEMO_MODE ? 4_000 : 24 * 3600_000,
  wavePlan: [
    { percentage: 30, delayMs: 0 },
    { percentage: 30, delayMs: DEMO_MODE ? 3_000 : 24 * 3600_000 },
  ],
  profitShares: { analysis: 500, trading: 1000, yield: 1000, orchestrator: 500 },
  userShareBps: 7000,
  maxSlippageBps: 50,
  yieldCheckIntervalMs: DEMO_MODE ? 3_000 : 15 * 60_000,
  profitDistributionIntervalMs: DEMO_MODE ? 6_000 : 7 * 24 * 3600_000,
  agentWallets: {
    orchestrator: "0xOrch_A1B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4E5F6",
    analysis:     "0xAnlys_F6E5D4C3B2A1F6E5D4C3B2A1F6E5D4C3B2A1",
    trading:      "0xTrade_1A2B3C4D5E6F1A2B3C4D5E6F1A2B3C4D5E6F",
    yield:        "0xYield_6F5E4D3C2B1A6F5E4D3C2B1A6F5E4D3C2B1A",
  },
  mantleRpcUrl: "https://rpc.mantle.xyz",
  x402FacilitatorUrl: "https://x402-facilitator.mantle.xyz",
  zkFinalityTimeoutMs: DEMO_MODE ? 10_000 : 90 * 60_000,
  zkProvingDelayMs: DEMO_MODE ? 1_000 : 45 * 60_000,
  zkL1SettlementDelayMs: DEMO_MODE ? 600 : 15 * 60_000,
  zkProverNetworkUrl: "https://prover.succinct.xyz/mantle",

  // ---- MNT Token Economics ----
  mntGasReserveTarget: 50,          // maintain 50 MNT for gas
  mntStakeRequirements: {           // minimum MNT stake per agent
    orchestrator: 100,
    analysis: 50,
    trading: 75,
    yield: 75,
  },
  mntRewardRatioBps: 500,           // 5% of profit converted to MNT rewards
  mntGovernanceAllocBps: 200,       // 2% of profit to governance treasury
  mntSlashPercentage: 5,            // 5% of stake slashed per failure
  mntPriceUSD: 0.67,               // simulated MNT/USD
};

export default config;
