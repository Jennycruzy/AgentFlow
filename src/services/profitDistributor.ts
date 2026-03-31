// ============================================================================
// services/profitDistributor.ts — Profit Distribution Service (v2)
// ============================================================================
// Distributes only zk-finalized profit. Flow:
//   1. Fund x402 pool with agent share of zk-proven profit
//   2. Execute mUSD payments to each agent via x402
//   3. Trigger MNT incentive distribution (conversion + rewards + governance)
// ============================================================================

import { AgentRole, Deposit, ProfitDistribution, YieldSnapshot } from "../types";
import { x402 } from "../payments/x402";
import { mntStaking } from "../staking/mntStaking";
import config from "../config";

export class ProfitDistributor {
  private distributions: ProfitDistribution[] = [];
  private totalDistributed = 0;

  async distribute(
    deposit: Deposit, snapshot: YieldSnapshot, zkProofId: string, cycle: number
  ): Promise<ProfitDistribution | null> {
    const zkProfit = snapshot.zkFinalizedProfit;
    if (zkProfit <= 0) {
      console.log(`  │  ├─ 💤 No zk-finalized profit to distribute`);
      return null;
    }

    // Deduct MNT reward + governance portions from distributable profit
    const mntRewardUSD = (zkProfit * config.mntRewardRatioBps) / 10_000;
    const govUSD = (zkProfit * config.mntGovernanceAllocBps) / 10_000;
    const distributableProfit = zkProfit - mntRewardUSD - govUSD;

    console.log(`  │  ┌─ 💸 PROFIT DISTRIBUTION [zk: ${zkProofId.slice(0, 16)}]`);
    console.log(`  │  │  ZK-proven profit: $${zkProfit.toFixed(4)}`);
    console.log(`  │  │  Stablecoin pool:  $${distributableProfit.toFixed(4)} (${100 - config.mntRewardRatioBps / 100 - config.mntGovernanceAllocBps / 100}%)`);
    console.log(`  │  │  MNT rewards:      $${mntRewardUSD.toFixed(4)} (${config.mntRewardRatioBps / 100}%)`);
    console.log(`  │  │  Governance:       $${govUSD.toFixed(4)} (${config.mntGovernanceAllocBps / 100}%)`);

    // Fund x402 pool with agent share of stablecoin portion
    const agentShareTotal = distributableProfit * 0.30;
    x402.addToPool(deposit.id, agentShareTotal);

    // Execute mUSD payments via x402
    const roles: AgentRole[] = ["analysis", "trading", "yield", "orchestrator"];
    const receipts: { role: AgentRole; amount: number; paymentId: string }[] = [];

    for (const role of roles) {
      const bps = config.profitShares[role];
      const receipt = await x402.executeAgentPayment({
        fromAgent: "orchestrator", toAgent: role, depositId: deposit.id,
        profitBasisPoints: bps, grossProfit: distributableProfit,
        taskReference: `dist_${deposit.id}_c${cycle}`,
        zkFinalityProof: zkProofId,
      });
      receipts.push({ role, amount: receipt.amount, paymentId: receipt.paymentId });
    }

    // MNT incentive distribution
    const mntDist = mntStaking.distributeMntIncentives(
      deposit.id, cycle, zkProfit, zkProofId
    );

    const userReturn = (distributableProfit * config.userShareBps) / 10_000;

    const distribution: ProfitDistribution = {
      depositId: deposit.id, grossProfit: snapshot.totalProfit,
      zkFinalizedProfit: zkProfit,
      stablecoinDistributions: [
        ...receipts.map(r => ({
          role: r.role as AgentRole | "user", wallet: config.agentWallets[r.role],
          amount: r.amount, basisPoints: config.profitShares[r.role], paymentId: r.paymentId,
        })),
        { role: "user" as const, wallet: deposit.userAddress,
          amount: userReturn, basisPoints: config.userShareBps, paymentId: "user_return" },
      ],
      mntIncentives: mntDist, userReturn: Math.round(userReturn * 10000) / 10000,
      timestamp: Date.now(), zkProofId,
    };

    this.distributions.push(distribution);
    this.totalDistributed += zkProfit;

    console.log(`  │  │  User return: $${userReturn.toFixed(4)} mUSD`);
    console.log(`  │  └─ ✅ Distribution complete (mUSD + MNT, all zk-verified)\n`);

    return distribution;
  }

  printSummary(): void {
    console.log("\n" + "═".repeat(78));
    console.log("  PROFIT DISTRIBUTION SUMMARY (zk-finalized, mUSD + MNT)");
    console.log("═".repeat(78));
    console.log(`  Cycles: ${this.distributions.length}`);
    console.log(`  Total zk-verified profit: $${this.totalDistributed.toFixed(4)}`);
    if (this.distributions.length > 0) {
      const userTotal = this.distributions.reduce((s, d) => s + d.userReturn, 0);
      console.log(`  Returned to users: $${userTotal.toFixed(4)}`);
    }
    console.log("═".repeat(78) + "\n");
  }
}
