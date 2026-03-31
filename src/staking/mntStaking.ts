// ============================================================================
// staking/mntStaking.ts — MNT Agent Staking & Incentives
// ============================================================================
// Manages the MNT token economy for the agent system:
//   - Agents must stake MNT before being hired
//   - Poor performance triggers slashing (reduces stake)
//   - Good performance earns MNT rewards
//   - A portion of profits is converted to MNT incentives
//   - Governance treasury accumulates MNT for future voting
//   - Gas reserve ensures the orchestrator can always execute
//
// This module integrates with the ZK finality watcher — stake updates
// require ZK finality before they are considered settled.
// ============================================================================

import { v4 as uuid } from "uuid";
import {
  AgentRole,
  AgentStake,
  MntGasReserve,
  MntRewardDistribution,
  GovernanceTreasury,
} from "../types";
import config from "../config";

export class MntStakingService {
  private stakes: Map<AgentRole, AgentStake> = new Map();
  private gasReserve: MntGasReserve;
  private governance: GovernanceTreasury;
  private rewardHistory: MntRewardDistribution[] = [];

  constructor() {
    // Initialize gas reserve
    this.gasReserve = {
      balanceMNT: config.mntGasReserveTarget,
      estimatedCostPerAction: 0.08,
      reservedForActions: 0,
      lastTopUpAt: Date.now(),
    };

    // Initialize governance treasury
    this.governance = {
      balanceMNT: 0,
      totalAllocated: 0,
      allocations: [],
    };

    console.log(`  💎 MNT staking service initialized`);
    console.log(
      `  │  Gas reserve: ${this.gasReserve.balanceMNT} MNT | ` +
      `MNT price: $${config.mntPriceUSD}`
    );
  }

  // -----------------------------------------------------------------------
  // Agent staking — must stake before being hired
  // -----------------------------------------------------------------------
  stakeAgent(role: AgentRole): AgentStake {
    const required = config.mntStakeRequirements[role];

    const stake: AgentStake = {
      agentRole: role,
      wallet: config.agentWallets[role],
      stakedMNT: required,
      minimumStake: required,
      slashCount: 0,
      rewardAccrued: 0,
      stakedAt: Date.now(),
      lastPerformanceCheck: Date.now(),
      performanceScore: 80, // start at 80/100
    };

    this.stakes.set(role, stake);

    console.log(
      `  │  ├─ 💎 ${role} staked ${required} MNT ` +
      `($${(required * config.mntPriceUSD).toFixed(2)})`
    );

    return stake;
  }

  // -----------------------------------------------------------------------
  // Validate agent has sufficient stake to be hired
  // -----------------------------------------------------------------------
  validateStake(role: AgentRole): boolean {
    const stake = this.stakes.get(role);
    if (!stake) return false;
    return stake.stakedMNT >= stake.minimumStake * 0.5; // allow up to 50% slash
  }

  // -----------------------------------------------------------------------
  // Slash agent stake for poor performance
  // -----------------------------------------------------------------------
  slashAgent(role: AgentRole, reason: string): number {
    const stake = this.stakes.get(role);
    if (!stake) return 0;

    const slashAmount = stake.stakedMNT * (config.mntSlashPercentage / 100);
    stake.stakedMNT -= slashAmount;
    stake.slashCount++;
    stake.performanceScore = Math.max(0, stake.performanceScore - 10);

    console.log(
      `  │  ├─ ⚠️  SLASH: ${role} lost ${slashAmount.toFixed(2)} MNT — ${reason}`
    );

    return slashAmount;
  }

  // -----------------------------------------------------------------------
  // Reward agent with MNT for good performance
  // -----------------------------------------------------------------------
  rewardAgent(role: AgentRole, mntAmount: number): void {
    const stake = this.stakes.get(role);
    if (!stake) return;

    stake.rewardAccrued += mntAmount;
    stake.performanceScore = Math.min(100, stake.performanceScore + 2);
    stake.lastPerformanceCheck = Date.now();
  }

  // -----------------------------------------------------------------------
  // Gas reserve management
  // -----------------------------------------------------------------------
  reserveGas(estimatedActions: number): boolean {
    const needed = estimatedActions * this.gasReserve.estimatedCostPerAction;
    if (this.gasReserve.balanceMNT < needed) {
      console.log(
        `  │  ├─ ⚠️  Insufficient MNT gas: need ${needed.toFixed(2)}, ` +
        `have ${this.gasReserve.balanceMNT.toFixed(2)}`
      );
      return false;
    }
    this.gasReserve.reservedForActions += needed;
    return true;
  }

  consumeGas(mntAmount: number): void {
    this.gasReserve.balanceMNT -= mntAmount;
    this.gasReserve.reservedForActions = Math.max(
      0, this.gasReserve.reservedForActions - mntAmount
    );
  }

  // -----------------------------------------------------------------------
  // Distribute MNT incentives from realized profit
  // Called after zk-finalized profit distribution
  // -----------------------------------------------------------------------
  distributeMntIncentives(
    depositId: string,
    cycle: number,
    zkFinalizedProfit: number,
    zkProofId: string
  ): MntRewardDistribution {
    // Convert small % of profit to MNT rewards
    const mntRewardPool =
      (zkFinalizedProfit * config.mntRewardRatioBps) / 10_000;
    const mntConverted = mntRewardPool / config.mntPriceUSD;

    // Governance allocation
    const govAllocationUSD =
      (zkFinalizedProfit * config.mntGovernanceAllocBps) / 10_000;
    const govAllocationMNT = govAllocationUSD / config.mntPriceUSD;
    this.governance.balanceMNT += govAllocationMNT;
    this.governance.totalAllocated += govAllocationMNT;
    this.governance.allocations.push({
      amount: govAllocationMNT,
      timestamp: Date.now(),
      depositId,
    });

    // Distribute MNT rewards to agents proportionally
    const roles: AgentRole[] = ["analysis", "trading", "yield", "orchestrator"];
    const totalShares = roles.reduce(
      (s, r) => s + config.profitShares[r], 0
    );

    const mntRewards = roles.map((role) => {
      const share = config.profitShares[role] / totalShares;
      const amount = mntConverted * share;
      this.rewardAgent(role, amount);
      return {
        role,
        amount: Math.round(amount * 10000) / 10000,
        reason: "profit_share" as const,
      };
    });

    const stablecoinDistributed =
      zkFinalizedProfit - mntRewardPool - govAllocationUSD;

    const distribution: MntRewardDistribution = {
      depositId,
      cycle,
      stablecoinDistributed: Math.round(stablecoinDistributed * 100) / 100,
      mntConverted: Math.round(mntConverted * 10000) / 10000,
      mntRewards,
      governanceAllocation: Math.round(govAllocationMNT * 10000) / 10000,
      timestamp: Date.now(),
      zkProofId,
    };

    this.rewardHistory.push(distribution);

    console.log(`  │  ├─ 💎 MNT INCENTIVE DISTRIBUTION:`);
    console.log(
      `  │  │  ├─ Stablecoin: $${stablecoinDistributed.toFixed(2)} mUSD`
    );
    console.log(
      `  │  │  ├─ MNT converted: ${mntConverted.toFixed(4)} MNT ` +
      `($${mntRewardPool.toFixed(4)})`
    );
    for (const r of mntRewards) {
      console.log(
        `  │  │  │  └─ ${r.role}: +${r.amount.toFixed(4)} MNT`
      );
    }
    console.log(
      `  │  │  ├─ Governance: +${govAllocationMNT.toFixed(4)} MNT ` +
      `(treasury: ${this.governance.balanceMNT.toFixed(4)} MNT)`
    );

    return distribution;
  }

  // -----------------------------------------------------------------------
  // Reports
  // -----------------------------------------------------------------------
  getStake(role: AgentRole): AgentStake | undefined {
    return this.stakes.get(role);
  }

  getGovernanceTreasury(): GovernanceTreasury {
    return this.governance;
  }

  printStakingReport(): void {
    console.log("\n" + "═".repeat(78));
    console.log("  MNT TOKEN ECONOMICS REPORT");
    console.log("═".repeat(78));

    console.log(`\n  GAS RESERVE:`);
    console.log(`    Balance: ${this.gasReserve.balanceMNT.toFixed(2)} MNT`);
    console.log(
      `    Value: $${(this.gasReserve.balanceMNT * config.mntPriceUSD).toFixed(2)}`
    );

    console.log(`\n  AGENT STAKES:`);
    console.log("  " + "─".repeat(72));
    for (const [role, stake] of this.stakes) {
      const value = (stake.stakedMNT * config.mntPriceUSD).toFixed(2);
      console.log(
        `  ${role.padEnd(14)} Staked: ${stake.stakedMNT.toFixed(2)} MNT ($${value})` +
        `  Rewards: ${stake.rewardAccrued.toFixed(4)} MNT` +
        `  Score: ${stake.performanceScore}/100` +
        `  Slashes: ${stake.slashCount}`
      );
    }

    console.log(`\n  GOVERNANCE TREASURY:`);
    console.log(`    Balance: ${this.governance.balanceMNT.toFixed(4)} MNT`);
    console.log(
      `    Value: $${(this.governance.balanceMNT * config.mntPriceUSD).toFixed(4)}`
    );
    console.log(`    Allocations: ${this.governance.allocations.length}`);

    console.log(`\n  MNT REWARD HISTORY: ${this.rewardHistory.length} distributions`);
    const totalMntRewarded = this.rewardHistory.reduce(
      (s, d) => s + d.mntConverted, 0
    );
    console.log(`    Total MNT distributed: ${totalMntRewarded.toFixed(4)} MNT`);
    console.log("═".repeat(78) + "\n");
  }
}

export const mntStaking = new MntStakingService();
