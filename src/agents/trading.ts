// ============================================================================
// agents/trading.ts — Trading Agent (v2)
// ============================================================================
// Validates ZK attestation before executing. Tracks MNT gas per trade.
// Refuses to deploy funds without a finalized deposit proof.
// ============================================================================

import { v4 as uuid } from "uuid";
import { TradeRequest, TradeResponse, TradeExecution, AllocationPlan, Position, ZkFinalityAttestation } from "../types";

export class TradingAgent {
  private tasksCompleted = 0;
  private totalVolume = 0;
  private totalGasMNT = 0;

  async executeTrades(req: TradeRequest): Promise<TradeResponse> {
    if (req.zkFinalityRequired) {
      const valid = req.depositZkAttestation.status === "FINALIZED" &&
        req.depositZkAttestation.l1SettlementTxHash !== null &&
        req.depositZkAttestation.proofId.startsWith("sp1_");
      if (!valid) {
        console.log(`  │  ├─ ❌ Trading REFUSED: no valid ZK attestation`);
        return { requestId: req.requestId, depositId: req.depositId, waveNumber: req.waveNumber,
          executions: [], totalDeployed: 0, totalGasCostMNT: 0, timestamp: Date.now(), pendingZkFinality: true };
      }
      console.log(`  │  ├─ 🔐 ZK verified: ${req.depositZkAttestation.proofId}`);
    }
    console.log(`  │  ├─ 💱 Wave ${req.waveNumber}: ${req.allocations.length} allocations`);

    const executions: TradeExecution[] = [];
    let deployed = 0, gas = 0;
    for (const alloc of req.allocations) {
      const slip = Math.floor(Math.random() * (req.maxSlippageBps * 0.8));
      const out = alloc.amountUSD * (1 - slip / 10000);
      const gasMNT = 0.05 + Math.random() * 0.1;
      const failed = Math.random() < 0.05;
      const exec: TradeExecution = {
        protocol: alloc.protocol, pool: alloc.pool,
        amountIn: alloc.amountUSD, amountOut: failed ? 0 : Math.round(out * 100) / 100,
        slippageBps: failed ? 0 : slip, txHash: `0x${this.hex(64)}`,
        status: failed ? "failed" : "success", gasUsedMNT: Math.round(gasMNT * 10000) / 10000,
      };
      executions.push(exec);
      if (!failed) deployed += exec.amountOut;
      gas += exec.gasUsedMNT;
      console.log(`  │  │  └─ ${failed ? "❌" : "✅"} ${alloc.protocol}: $${alloc.amountUSD.toFixed(2)} → $${exec.amountOut.toFixed(2)} (gas: ${gasMNT.toFixed(4)} MNT)`);
    }

    this.tasksCompleted++;
    this.totalVolume += deployed;
    this.totalGasMNT += gas;

    console.log(`  │  ├─ 📝 ${executions.filter(e => e.status === "success").length}/${executions.length} OK, $${deployed.toFixed(2)} deployed, ${gas.toFixed(4)} MNT gas`);

    return { requestId: req.requestId, depositId: req.depositId, waveNumber: req.waveNumber,
      executions, totalDeployed: deployed, totalGasCostMNT: gas, timestamp: Date.now(), pendingZkFinality: true };
  }

  buildPositions(executions: TradeExecution[], allocations: AllocationPlan[]): Position[] {
    return executions.filter(e => e.status === "success").map(exec => {
      const alloc = allocations.find(a => a.protocol === exec.protocol);
      return {
        protocol: exec.protocol, pool: exec.pool,
        depositedAmount: exec.amountOut, currentValue: exec.amountOut,
        entryAPY: alloc?.expectedAPY ?? 0, currentAPY: alloc?.expectedAPY ?? 0,
        deployedAt: Date.now(), lastZkFinalizedValue: exec.amountOut,
        lastZkFinalizedAt: Date.now(), involvesMNT: false,
      };
    });
  }

  getTaskCount(): number { return this.tasksCompleted; }
  getTotalVolume(): number { return this.totalVolume; }
  getTotalGasMNT(): number { return this.totalGasMNT; }
  private hex(n: number): string { const c = "0123456789abcdef"; let r = ""; for (let i = 0; i < n; i++) r += c[Math.floor(Math.random() * 16)]; return r; }
}
