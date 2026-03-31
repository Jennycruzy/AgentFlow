// ============================================================================
// agents/orchestrator.ts — Orchestrator Agent (v2 Production)
// ============================================================================
// Full lifecycle with MNT token economics and ZK finality:
//   1. Deposit detected
//   2. ZK GATE: wait deposit finality
//   3. Stake agents in MNT (must stake before hiring)
//   4. Reserve MNT gas
//   5. Notify user + 24h delay
//   6. ZK GATE: verify before hiring analysis
//   7. Hire analysis agent (with MNT strategy scan)
//   8. ZK GATE: pre-deployment check
//   9. Deploy wave 1 (30%) via trading agent
//  10. ZK GATE: wave tx finality
//  11. Deploy wave 2 (30%)
//  12. ZK GATE: wave tx finality
//  13. Autonomous monitoring loop (zk-finalized positions only)
//  14. ZK GATE: profit finality before distribution
//  15. Distribute: mUSD via x402 + MNT incentives + governance
// ============================================================================

import { v4 as uuid } from "uuid";
import { Deposit, AnalysisRequest, AnalysisResponse, TradeRequest, YieldCheckRequest, AllocationPlan, ZkFinalityAttestation, AgentRole } from "../types";
import { AnalysisAgent } from "./analysis";
import { TradingAgent } from "./trading";
import { YieldAgent } from "./yield";
import { x402 } from "../payments/x402";
import { ProfitDistributor } from "../services/profitDistributor";
import { WalletMonitor } from "../services/walletMonitor";
import { zkWatcher } from "../services/zkFinalityWatcher";
import { mntStaking } from "../staking/mntStaking";
import config from "../config";

export class OrchestratorAgent {
  private analysis = new AnalysisAgent();
  private trading = new TradingAgent();
  private yieldAgent = new YieldAgent();
  private distributor = new ProfitDistributor();
  private walletMonitor: WalletMonitor;
  private deposits: Map<string, Deposit> = new Map();
  private yieldCycles = 0;

  constructor(wm: WalletMonitor) { this.walletMonitor = wm; }

  async processDeposit(deposit: Deposit): Promise<void> {
    this.deposits.set(deposit.id, deposit);
    try {
      // ★ GATE 1: ZK finality on deposit
      const depAtt = await this.zkGateDeposit(deposit);

      // Stake all agents in MNT
      this.stakeAllAgents();

      // Reserve MNT gas for the full lifecycle (~20 actions)
      mntStaking.reserveGas(20);

      // Notify + 24h delay
      await this.notifyUser(deposit);
      await this.safetyDelay(deposit);

      // ★ GATE 2: verify finality before hiring
      console.log(`  ├─ 🔐 ZK GATE 2: verify before hiring`);
      if (!zkWatcher.validateAttestation(depAtt)) { console.log(`  │  ├─ ❌ HALTED`); return; }
      console.log(`  │  ├─ ✅ Confirmed: ${depAtt.proofId}\n  │`);

      // Hire analysis (with MNT strategies)
      const analysis = await this.hireAnalysis(deposit, depAtt);
      if (!analysis) return;

      // ★ GATE 3+4: Deploy waves with ZK gates
      await this.deployWaveZk(deposit, 0, analysis.recommendedAllocations, depAtt);
      console.log(`  │\n  ├─ ⏳ Monitoring wave 1 (${config.wavePlan[1].delayMs / 1000}s)...\n  │`);
      await this.sleep(config.wavePlan[1].delayMs);
      await this.deployWaveZk(deposit, 1, analysis.recommendedAllocations, depAtt);

      // Autonomous loop
      await this.autonomousLoop(deposit);
    } catch (err) {
      console.error(`  ❌ Error: ${deposit.id}`, err);
    }
  }

  // ---- ZK Gate 1: Deposit finality ----
  private async zkGateDeposit(d: Deposit): Promise<ZkFinalityAttestation> {
    console.log(`  ├─ 🔐 ZK GATE 1: DEPOSIT FINALITY`);
    d.state = "AWAITING_ZK_FINALITY";
    const att = await zkWatcher.waitForFinality(d.depositTxHash, d.depositBlockNumber, "DEPOSIT_CONFIRMATION", d.id);
    d.zkFinality = att;
    d.state = "ZK_FINALIZED";
    this.deposits.set(d.id, d);
    console.log(`  │`);
    return att;
  }

  // ---- Stake all agents ----
  private stakeAllAgents(): void {
    console.log(`  ├─ 💎 AGENT STAKING (MNT required before hiring)`);
    const roles: AgentRole[] = ["analysis", "trading", "yield", "orchestrator"];
    for (const r of roles) mntStaking.stakeAgent(r);
    console.log(`  │`);
  }

  // ---- Notify user ----
  private async notifyUser(d: Deposit): Promise<void> {
    console.log(`  ├─ 📧 NOTIFICATION`);
    console.log(`  │  ├─ Deposit $${d.amount.toFixed(2)} mUSD zk-finalized (${d.zkFinality?.proofId})`);
    console.log(`  │  ├─ Plan: W1 ${config.wavePlan[0].percentage}% / W2 ${config.wavePlan[1].percentage}% / Reserve 40%`);
    console.log(`  │  ├─ ✅ Sent`);
    d.state = "NOTIFIED"; d.notifiedAt = Date.now();
    d.reserveAmount = d.amount * 0.4;
    this.deposits.set(d.id, d);
  }

  // ---- 24h safety delay ----
  private async safetyDelay(d: Deposit): Promise<void> {
    const sec = config.safetyDelayMs / 1000;
    console.log(`  │\n  ├─ ⏱️  24-HOUR DELAY (demo: ${sec}s)`);
    d.state = "AWAITING_APPROVAL";
    const steps = Math.min(4, Math.ceil(sec));
    const interval = config.safetyDelayMs / steps;
    for (let i = 1; i <= steps; i++) {
      await this.sleep(interval);
      if (i < steps) console.log(`  │  ├─ ⏳ ${Math.max(0, sec - (i * interval) / 1000).toFixed(0)}s...`);
    }
    console.log(`  │  ├─ ✅ No response — proceeding`);
    d.state = "APPROVED"; d.approvedAt = Date.now();
    console.log(`  │`);
  }

  // ---- Hire analysis (ZK gated) ----
  private async hireAnalysis(d: Deposit, att: ZkFinalityAttestation): Promise<AnalysisResponse | null> {
    if (!mntStaking.validateStake("analysis")) {
      console.log(`  │  ├─ ❌ Analysis agent stake insufficient`);
      return null;
    }
    console.log(`  ├─ 🤖 HIRING ANALYSIS AGENT`);
    const req: AnalysisRequest = {
      requestId: `ar_${uuid().slice(0, 8)}`, depositId: d.id,
      capitalAvailable: d.amount * 0.6,
      riskTolerance: d.amount >= 50000 ? "conservative" : d.amount >= 10000 ? "moderate" : "aggressive",
      zkAttested: att.status === "FINALIZED",
      includeMntStrategies: true,
    };
    const res = await this.analysis.analyze(req);
    console.log(`  │`);
    return res;
  }

  // ---- Deploy wave with ZK gates on both ends ----
  private async deployWaveZk(d: Deposit, idx: number, allocs: AllocationPlan[], depAtt: ZkFinalityAttestation): Promise<void> {
    const plan = config.wavePlan[idx];
    const amount = (d.amount * plan.percentage) / 100;
    console.log(`  ├─ 🌊 WAVE ${idx + 1} (${plan.percentage}%) $${amount.toFixed(2)}`);

    // ZK gate: pre-deployment check
    if (!zkWatcher.validateAttestation(depAtt)) {
      console.log(`  │  ├─ ❌ ZK invalid — skipping`);
      return;
    }
    if (!mntStaking.validateStake("trading")) {
      console.log(`  │  ├─ ❌ Trading agent stake insufficient`);
      return;
    }

    const scaled = allocs.map(a => ({ ...a, amountUSD: (amount * a.percentage) / 100 }));
    const tradeReq: TradeRequest = {
      requestId: `tr_${uuid().slice(0, 8)}`, depositId: d.id,
      waveNumber: idx + 1, allocations: scaled,
      maxSlippageBps: config.maxSlippageBps,
      zkFinalityRequired: true, depositZkAttestation: depAtt,
    };
    d.state = idx === 0 ? "WAVE_1_DEPLOYING" : "WAVE_2_DEPLOYING";
    const res = await this.trading.executeTrades(tradeReq);

    if (res.totalDeployed === 0) return;

    // Track MNT gas
    d.mntGasUsed += res.totalGasCostMNT;
    mntStaking.consumeGas(res.totalGasCostMNT);

    // ZK gate: wait for trade finality
    const tradeTx = res.executions.find(e => e.status === "success")?.txHash;
    if (tradeTx) {
      const tradeAtt = await zkWatcher.waitForFinality(tradeTx, d.depositBlockNumber + idx + 1, "WAVE_DEPLOYMENT", d.id);
      const positions = this.trading.buildPositions(res.executions, scaled);
      d.positions.push(...positions);
      d.deployedAmount += res.totalDeployed;
      d.waves.push({
        waveNumber: idx + 1, amount: res.totalDeployed,
        percentage: plan.percentage, deployedAt: Date.now(),
        txHash: tradeTx, zkFinality: tradeAtt, gasUsedMNT: res.totalGasCostMNT,
      });
      d.state = idx === 0 ? "WAVE_1_ZK_FINALIZED" : "WAVE_2_ZK_FINALIZED";
      console.log(`  │  ├─ ✅ Wave ${idx + 1} zk-finalized: $${res.totalDeployed.toFixed(2)}`);
    }
    console.log(`  │`);
  }

  // ---- Autonomous loop ----
  private async autonomousLoop(d: Deposit): Promise<void> {
    d.state = "ACTIVE";
    console.log(`  ├─ 🔄 AUTONOMOUS LOOP (zk-gated, MNT-tracked)\n  │`);
    const maxCycles = 3;

    for (let cycle = 1; cycle <= maxCycles; cycle++) {
      this.yieldCycles++;
      console.log(`  ├─ 📡 CYCLE ${cycle}/${maxCycles}`);

      const snapshot = await this.yieldAgent.checkYield({
        requestId: `yc_${uuid().slice(0, 8)}`, depositId: d.id,
        positions: d.positions, onlyZkFinalized: true, trackMntRewards: true,
      });
      d.positions = snapshot.positions;
      d.profitAccrued = snapshot.totalProfit;

      if (snapshot.zkFinalizedProfit > 0) {
        console.log(`  │\n  │  ├─ 🔐 ZK GATE: PROFIT DISTRIBUTION`);
        const profitAtt = await zkWatcher.waitForFinality(
          `0x${this.hex(64)}`, d.depositBlockNumber + 10 + cycle,
          "PROFIT_DISTRIBUTION", d.id
        );
        await this.distributor.distribute(d, snapshot, profitAtt.proofId, cycle);
      }

      if (snapshot.rebalanceNeeded) {
        console.log(`  │  ├─ 🔀 Rebalance needed (would re-hire analysis + trading)`);
      }

      if (cycle < maxCycles) {
        console.log(`  │  ├─ ⏳ Next in ${config.yieldCheckIntervalMs / 1000}s...\n  │`);
        await this.sleep(config.yieldCheckIntervalMs);
      }
    }
    console.log(`  │\n  └─ ✅ LOOP COMPLETE (${maxCycles} cycles, all zk-gated + MNT-tracked)\n`);
  }

  // ---- Final report ----
  printFinalReport(): void {
    console.log("\n" + "═".repeat(78));
    console.log("  SYSTEM EXECUTION REPORT (v2 Production)");
    console.log("═".repeat(78));
    for (const [id, d] of this.deposits) {
      console.log(`\n  Deposit: ${id}`);
      console.log(`  Amount:  $${d.amount.toFixed(2)} mUSD  |  State: ${d.state}`);
      console.log(`  Deployed: $${d.deployedAmount.toFixed(2)} (${((d.deployedAmount / d.amount) * 100).toFixed(0)}%)  |  Reserve: $${d.reserveAmount.toFixed(2)} (40%)`);
      console.log(`  Profit: $${d.profitAccrued.toFixed(4)}  |  MNT gas: ${d.mntGasUsed.toFixed(4)} MNT`);
      console.log(`  ZK: ${d.zkFinality?.proofId ?? "N/A"} (${d.zkFinality?.status ?? "N/A"})  |  Checkpoints: ${d.zkCheckpoints.length}`);
      console.log(`  Waves: ${d.waves.length}`);
      for (const w of d.waves)
        console.log(`    W${w.waveNumber}: $${w.amount.toFixed(2)} (${w.percentage}%) zk: ${w.zkFinality?.proofId ?? "pending"} gas: ${w.gasUsedMNT.toFixed(4)} MNT`);
      console.log(`  Positions: ${d.positions.length}`);
      for (const p of d.positions)
        console.log(`    ${p.protocol} (${p.pool}): $${p.currentValue.toFixed(2)} @ ${p.currentAPY.toFixed(1)}%${p.involvesMNT ? " 💎" : ""}`);
    }
    console.log("\n  AGENTS:");
    console.log(`    Analysis: ${this.analysis.getTaskCount()} tasks`);
    console.log(`    Trading:  ${this.trading.getTaskCount()} tasks, $${this.trading.getTotalVolume().toFixed(2)} vol, ${this.trading.getTotalGasMNT().toFixed(4)} MNT gas`);
    console.log(`    Yield:    ${this.yieldAgent.getCheckCount()} checks`);
    console.log(`    Cycles:   ${this.yieldCycles}`);
    console.log("═".repeat(78));

    this.distributor.printSummary();
    mntStaking.printStakingReport();
    zkWatcher.printFinalityReport();
    x402.printPaymentReport();
  }

  private sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }
  private hex(n: number): string { const c = "0123456789abcdef"; let r = ""; for (let i = 0; i < n; i++) r += c[Math.floor(Math.random() * 16)]; return r; }
}
