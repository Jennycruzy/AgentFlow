// ============================================================================
// agents/analysis.ts — Analysis Agent (v2)
// ============================================================================
// Now scans for MNT-specific yield opportunities (staking, LP incentives).
// Requires zkAttested=true. Returns separate mntOpportunities array.
// ============================================================================

import { v4 as uuid } from "uuid";
import { AnalysisRequest, AnalysisResponse, ProtocolOpportunity, AllocationPlan } from "../types";

const PROTOCOLS: ProtocolOpportunity[] = [
  { protocol: "Merchant Moe", pool: "mUSD/USDC", currentAPY: 7.2, tvl: 45e6, riskScore: 22, auditStatus: "audited", involvesMNT: false },
  { protocol: "INIT Capital", pool: "mUSD Lending", currentAPY: 8.4, tvl: 28e6, riskScore: 35, auditStatus: "audited", involvesMNT: false },
  { protocol: "Aave (Mantle)", pool: "mUSD Supply", currentAPY: 5.1, tvl: 120e6, riskScore: 12, auditStatus: "audited", involvesMNT: false },
  { protocol: "AGNI Finance", pool: "mUSD/WETH", currentAPY: 11.3, tvl: 8.5e6, riskScore: 55, auditStatus: "audited", involvesMNT: false },
  { protocol: "Lendle", pool: "mUSD Market", currentAPY: 6.8, tvl: 15e6, riskScore: 30, auditStatus: "audited", involvesMNT: false },
  // MNT-specific opportunities
  { protocol: "Merchant Moe", pool: "MNT/mUSD LP", currentAPY: 14.8, tvl: 12e6, riskScore: 40, auditStatus: "audited", involvesMNT: true },
  { protocol: "Mantle LSP", pool: "mETH staking", currentAPY: 3.2, tvl: 927e6, riskScore: 8, auditStatus: "audited", involvesMNT: true },
  { protocol: "AGNI Finance", pool: "MNT/WETH LP", currentAPY: 18.5, tvl: 4.2e6, riskScore: 62, auditStatus: "audited", involvesMNT: true },
];

export class AnalysisAgent {
  private tasksCompleted = 0;

  async analyze(req: AnalysisRequest): Promise<AnalysisResponse | null> {
    if (!req.zkAttested) {
      console.log(`  │  ├─ ❌ Analysis REFUSED: not zk-finalized`);
      return null;
    }
    console.log(`  │  ├─ 🔐 ZK confirmed — scanning ${PROTOCOLS.length} protocols...`);

    const maxRisk = req.riskTolerance === "conservative" ? 35 : req.riskTolerance === "moderate" ? 55 : 80;
    const eligible = PROTOCOLS.filter((p) => p.riskScore <= maxRisk && !p.involvesMNT);
    const mntOpps = req.includeMntStrategies
      ? PROTOCOLS.filter((p) => p.involvesMNT && p.riskScore <= maxRisk + 10)
      : [];

    const ranked = [...eligible].sort((a, b) => b.currentAPY / b.riskScore - a.currentAPY / a.riskScore);
    const selected = ranked.slice(0, 3);
    const allocations = this.buildAllocation(selected, req.capitalAvailable);
    const blendedAPY = allocations.reduce((s, a) => s + a.expectedAPY * (a.percentage / 100), 0);

    this.tasksCompleted++;

    console.log(`  │  ├─ 📊 ${allocations.length} protocols, blended ${blendedAPY.toFixed(1)}% APY`);
    if (mntOpps.length > 0) {
      console.log(`  │  ├─ 💎 ${mntOpps.length} MNT yield opportunities found`);
      for (const m of mntOpps) {
        console.log(`  │  │  └─ ${m.protocol} (${m.pool}): ${m.currentAPY}% APY`);
      }
    }
    for (const a of allocations) {
      console.log(`  │  │  └─ ${a.protocol}: ${a.percentage}% → $${a.amountUSD.toFixed(2)} @ ${a.expectedAPY}%`);
    }

    return {
      requestId: req.requestId, depositId: req.depositId,
      opportunities: ranked, recommendedAllocations: allocations,
      mntOpportunities: mntOpps, blendedAPY: Math.round(blendedAPY * 100) / 100,
      riskSummary: `${allocations.length} audited protocols, avg risk ${Math.round(selected.reduce((s, p) => s + p.riskScore, 0) / selected.length)}/100`,
      timestamp: Date.now(),
    };
  }

  private buildAllocation(protocols: ProtocolOpportunity[], capital: number): AllocationPlan[] {
    if (!protocols.length) return [];
    const scores = protocols.map((p) => p.currentAPY / p.riskScore);
    const total = scores.reduce((s, v) => s + v, 0);
    return protocols.map((p, i) => ({
      protocol: p.protocol, pool: p.pool,
      percentage: Math.min(Math.round((scores[i] / total) * 100), 50),
      expectedAPY: p.currentAPY,
      amountUSD: (capital * Math.min(Math.round((scores[i] / total) * 100), 50)) / 100,
    }));
  }

  getTaskCount(): number { return this.tasksCompleted; }
}
