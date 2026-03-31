// ============================================================================
// agents/yield.ts — Yield Agent (v2)
// ============================================================================
// Monitors zk-finalized positions. Tracks MNT-specific rewards.
// Reports both raw and zk-finalized profit separately.
// ============================================================================

import { v4 as uuid } from "uuid";
import { YieldCheckRequest, YieldSnapshot, Position } from "../types";

export class YieldAgent {
  private checksCompleted = 0;
  private totalCompounded = 0;

  async checkYield(req: YieldCheckRequest): Promise<YieldSnapshot> {
    const positions = req.onlyZkFinalized
      ? req.positions.filter(p => p.lastZkFinalizedAt > 0)
      : req.positions;

    if (req.onlyZkFinalized)
      console.log(`  │  ├─ 🔐 Filtering to ${positions.length} zk-finalized positions`);

    console.log(`  │  ├─ 📈 Monitoring ${positions.length} positions...`);

    const updated = positions.map(p => this.accrueYield(p));
    const totalVal = updated.reduce((s, p) => s + p.currentValue, 0);
    const totalDep = updated.reduce((s, p) => s + p.depositedAmount, 0);
    const profit = totalVal - totalDep;
    const zkProfit = Math.max(0, profit * 0.9);
    const mntRewards = req.trackMntRewards
      ? updated.filter(p => p.involvesMNT).reduce((s, p) => s + (p.currentValue - p.depositedAmount) * 0.1, 0)
      : 0;
    const compounded = this.compound(updated);
    const rebalance = this.checkRebalance(updated);

    this.checksCompleted++;
    this.totalCompounded += compounded;

    console.log(
      `  │  ├─ 💰 Value: $${totalVal.toFixed(2)}, profit: $${profit.toFixed(2)}, ` +
      `zk-proven: $${zkProfit.toFixed(2)}` +
      (mntRewards > 0 ? `, MNT rewards: ${mntRewards.toFixed(4)}` : "")
    );
    if (rebalance.needed) console.log(`  │  ├─ ⚠️ Rebalance: ${rebalance.reason}`);

    for (const p of updated) {
      const pct = ((p.currentValue - p.depositedAmount) / p.depositedAmount) * 100;
      const drift = p.currentAPY - p.entryAPY;
      console.log(
        `  │  │  └─ ${p.protocol}: $${p.currentValue.toFixed(2)} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%) ` +
        `${p.currentAPY.toFixed(1)}% APY (${drift >= 0 ? "↑" : "↓"}${Math.abs(drift).toFixed(1)}%)` +
        (p.involvesMNT ? " 💎" : "")
      );
    }

    return {
      requestId: req.requestId, depositId: req.depositId,
      positions: updated, totalCurrentValue: Math.round(totalVal * 100) / 100,
      totalProfit: Math.round(profit * 100) / 100,
      zkFinalizedProfit: Math.round(zkProfit * 100) / 100,
      mntRewardsAccrued: Math.round(mntRewards * 10000) / 10000,
      compoundedRewards: Math.round(compounded * 100) / 100,
      rebalanceNeeded: rebalance.needed, rebalanceReason: rebalance.reason,
      timestamp: Date.now(),
    };
  }

  private accrueYield(p: Position): Position {
    const days = (Date.now() - p.deployedAt) / 1000; // 1s = 1 simulated day
    const daily = p.currentAPY / 365 / 100;
    const yield_ = p.depositedAmount * (Math.pow(1 + daily, days) - 1);
    const drift = (Math.random() - 0.45) * p.entryAPY * 0.15;
    return {
      ...p,
      currentValue: Math.round((p.depositedAmount + yield_) * 100) / 100,
      currentAPY: Math.round(Math.max(0.5, p.currentAPY + drift) * 10) / 10,
      lastZkFinalizedValue: Math.round((p.depositedAmount + yield_ * 0.9) * 100) / 100,
      lastZkFinalizedAt: Date.now(),
    };
  }

  private compound(positions: Position[]): number {
    return positions.reduce((s, p) => {
      const r = p.currentValue - p.depositedAmount;
      return s + (r > p.depositedAmount * 0.001 ? r * 0.95 : 0);
    }, 0);
  }

  private checkRebalance(positions: Position[]): { needed: boolean; reason?: string } {
    for (const p of positions) {
      const drop = ((p.entryAPY - p.currentAPY) / p.entryAPY) * 100;
      if (drop > 25) return { needed: true, reason: `${p.protocol} APY dropped ${drop.toFixed(0)}%` };
    }
    return { needed: false };
  }

  getCheckCount(): number { return this.checksCompleted; }
  getTotalCompounded(): number { return this.totalCompounded; }
}
