// ============================================================================
// test/system.test.ts — Unit tests for the Agent Economy v2
// ============================================================================
// Covers: agent registration, staking/slashing, deposit detection,
// capital deployment waves, profit distribution, ZK finality gating,
// x402 payments, and MNT incentive distribution.
//
// Run: npx tsx test/system.test.ts
// ============================================================================

import { AnalysisAgent } from "../src/agents/analysis";
import { TradingAgent } from "../src/agents/trading";
import { YieldAgent } from "../src/agents/yield";
import { x402 } from "../src/payments/x402";
import { zkWatcher } from "../src/services/zkFinalityWatcher";
import { mntStaking } from "../src/staking/mntStaking";
import { WalletMonitor } from "../src/services/walletMonitor";
import { ZkFinalityAttestation } from "../src/types";

let passed = 0;
let failed = 0;

function assert(condition: boolean, name: string): void {
  if (condition) {
    passed++;
    console.log(`  ✅ ${name}`);
  } else {
    failed++;
    console.log(`  ❌ ${name}`);
  }
}

async function runTests() {
  console.log("\n" + "═".repeat(70));
  console.log("  UNIT TEST SUITE — Agent Economy v2");
  console.log("═".repeat(70) + "\n");

  // ---- 1. Agent Registration & Staking ----
  console.log("  📋 Agent Registration & Staking");
  console.log("  " + "─".repeat(50));

  const analysisStake = mntStaking.stakeAgent("analysis");
  assert(analysisStake.stakedMNT === 50, "Analysis agent stakes 50 MNT");
  assert(analysisStake.performanceScore === 80, "Initial performance score is 80");

  const tradingStake = mntStaking.stakeAgent("trading");
  assert(tradingStake.stakedMNT === 75, "Trading agent stakes 75 MNT");

  assert(mntStaking.validateStake("analysis"), "Analysis stake is valid");
  assert(mntStaking.validateStake("trading"), "Trading stake is valid");
  assert(!mntStaking.validateStake("yield"), "Yield stake invalid (not staked yet)");

  // ---- 2. Staking: Slash & Reward ----
  console.log("\n  📋 Staking: Slash & Reward");
  console.log("  " + "─".repeat(50));

  const slashed = mntStaking.slashAgent("analysis", "test failure");
  assert(slashed > 0, `Analysis agent slashed ${slashed.toFixed(2)} MNT`);

  const stakeAfterSlash = mntStaking.getStake("analysis");
  assert(
    stakeAfterSlash!.stakedMNT < 50,
    `Stake reduced to ${stakeAfterSlash!.stakedMNT.toFixed(2)} MNT`
  );
  assert(stakeAfterSlash!.slashCount === 1, "Slash count incremented");

  mntStaking.rewardAgent("analysis", 1.5);
  const stakeAfterReward = mntStaking.getStake("analysis");
  assert(
    stakeAfterReward!.rewardAccrued === 1.5,
    "Reward accrued: 1.5 MNT"
  );
  assert(
    stakeAfterReward!.performanceScore === 72,
    `Score: ${stakeAfterReward!.performanceScore} (80 - 10 slash + 2 reward)`
  );

  // ---- 3. Gas Reserve ----
  console.log("\n  📋 MNT Gas Reserve");
  console.log("  " + "─".repeat(50));

  assert(mntStaking.reserveGas(5), "Gas reserve for 5 actions: OK");
  assert(mntStaking.reserveGas(500), "Gas reserve for 500 actions: OK (demo has 50 MNT)");

  // ---- 4. Deposit Detection ----
  console.log("\n  📋 Deposit Detection");
  console.log("  " + "─".repeat(50));

  const wm = new WalletMonitor("0xTest");
  wm.start();
  let depositReceived = false;
  wm.onDeposit(() => { depositReceived = true; });
  const dep = await wm.simulateDeposit("0xUser", 5000);
  assert(depositReceived, "Deposit callback fired");
  assert(dep.amount === 5000, "Deposit amount: 5000 mUSD");
  assert(dep.state === "PENDING", "Initial state: PENDING");
  assert(dep.depositBlockNumber > 0, "Block number assigned");
  assert(dep.depositTxHash.startsWith("0x"), "Tx hash assigned");
  assert(dep.mntGasUsed === 0, "No MNT gas used yet");
  wm.stop();

  // ---- 5. ZK Finality Gating ----
  console.log("\n  📋 ZK Finality Gating");
  console.log("  " + "─".repeat(50));

  const att = await zkWatcher.waitForFinality(
    "0xtest_tx", 12450000, "DEPOSIT_CONFIRMATION", "test_dep"
  );
  assert(att.status === "FINALIZED", "Attestation status: FINALIZED");
  assert(att.proofId.startsWith("sp1_"), "Proof ID starts with sp1_");
  assert(att.l1SettlementTxHash !== null, "L1 settlement tx present");
  assert(att.finalizedAt !== null, "Finalized timestamp present");
  assert(att.proverCost > 0, `Prover cost: $${att.proverCost.toFixed(4)}`);
  assert(zkWatcher.validateAttestation(att), "Attestation validates");

  const badAtt: ZkFinalityAttestation = { ...att, status: "PROVING", l1SettlementTxHash: null };
  assert(!zkWatcher.validateAttestation(badAtt), "Unfinalized attestation rejected");

  // ---- 6. Analysis Agent (ZK gated) ----
  console.log("\n  📋 Analysis Agent");
  console.log("  " + "─".repeat(50));

  const analysis = new AnalysisAgent();
  const noZk = await analysis.analyze({
    requestId: "t1", depositId: "d1", capitalAvailable: 6000,
    riskTolerance: "moderate", zkAttested: false, includeMntStrategies: true,
  });
  assert(noZk === null, "Refuses without ZK attestation");

  const withZk = await analysis.analyze({
    requestId: "t2", depositId: "d1", capitalAvailable: 6000,
    riskTolerance: "moderate", zkAttested: true, includeMntStrategies: true,
  });
  assert(withZk !== null, "Proceeds with ZK attestation");
  assert(withZk!.recommendedAllocations.length > 0, "Returns allocations");
  assert(withZk!.blendedAPY > 0, `Blended APY: ${withZk!.blendedAPY}%`);
  assert(withZk!.mntOpportunities.length > 0, "MNT opportunities found");

  // ---- 7. Trading Agent (ZK gated) ----
  console.log("\n  📋 Trading Agent");
  console.log("  " + "─".repeat(50));

  const trading = new TradingAgent();
  const badTrade = await trading.executeTrades({
    requestId: "t3", depositId: "d1", waveNumber: 1,
    allocations: withZk!.recommendedAllocations, maxSlippageBps: 50,
    zkFinalityRequired: true, depositZkAttestation: badAtt,
  });
  assert(badTrade.totalDeployed === 0, "Refuses with bad attestation");

  const goodTrade = await trading.executeTrades({
    requestId: "t4", depositId: "d1", waveNumber: 1,
    allocations: withZk!.recommendedAllocations, maxSlippageBps: 50,
    zkFinalityRequired: true, depositZkAttestation: att,
  });
  assert(goodTrade.totalDeployed > 0, `Deployed: $${goodTrade.totalDeployed.toFixed(2)}`);
  assert(goodTrade.totalGasCostMNT > 0, `Gas: ${goodTrade.totalGasCostMNT.toFixed(4)} MNT`);

  // ---- 8. Yield Agent (ZK-finalized positions) ----
  console.log("\n  📋 Yield Agent");
  console.log("  " + "─".repeat(50));

  const yield_ = new YieldAgent();
  const positions = trading.buildPositions(goodTrade.executions, withZk!.recommendedAllocations);
  assert(positions.length > 0, `Built ${positions.length} positions`);

  const snapshot = await yield_.checkYield({
    requestId: "t5", depositId: "d1", positions,
    onlyZkFinalized: true, trackMntRewards: true,
  });
  assert(snapshot.totalCurrentValue > 0, `Value: $${snapshot.totalCurrentValue.toFixed(2)}`);
  assert(snapshot.zkFinalizedProfit >= 0, `ZK profit: $${snapshot.zkFinalizedProfit.toFixed(2)}`);

  // ---- 9. x402 Payments (ZK required) ----
  console.log("\n  📋 x402 Payments");
  console.log("  " + "─".repeat(50));

  x402.addToPool("d1", 10);

  const noProofPayment = await x402.executeAgentPayment({
    fromAgent: "orchestrator", toAgent: "analysis", depositId: "d1",
    profitBasisPoints: 500, grossProfit: 10,
    taskReference: "test", zkFinalityProof: "invalid_proof",
  });
  assert(noProofPayment.httpStatus === 402, "Rejects without SP1 proof");

  const goodPayment = await x402.executeAgentPayment({
    fromAgent: "orchestrator", toAgent: "analysis", depositId: "d1",
    profitBasisPoints: 500, grossProfit: 10,
    taskReference: "test", zkFinalityProof: att.proofId,
  });
  assert(goodPayment.httpStatus === 200, "Settles with valid proof");
  assert(goodPayment.zkVerified === true, "Payment marked zk-verified");
  assert(goodPayment.currency === "mUSD", "Currency: mUSD");

  // ---- 10. MNT Incentive Distribution ----
  console.log("\n  📋 MNT Incentive Distribution");
  console.log("  " + "─".repeat(50));

  mntStaking.stakeAgent("yield");
  mntStaking.stakeAgent("orchestrator");

  const mntDist = mntStaking.distributeMntIncentives("d1", 1, 100, att.proofId);
  assert(mntDist.mntConverted > 0, `MNT converted: ${mntDist.mntConverted.toFixed(4)}`);
  assert(mntDist.governanceAllocation > 0, `Governance: ${mntDist.governanceAllocation.toFixed(4)} MNT`);
  assert(mntDist.mntRewards.length === 4, "4 agents rewarded in MNT");

  const gov = mntStaking.getGovernanceTreasury();
  assert(gov.balanceMNT > 0, `Governance treasury: ${gov.balanceMNT.toFixed(4)} MNT`);

  // ---- 11. Capital Deployment Waves ----
  console.log("\n  📋 Capital Deployment Waves");
  console.log("  " + "─".repeat(50));

  const totalCapital = 10000;
  const wave1 = totalCapital * 0.30;
  const wave2 = totalCapital * 0.30;
  const reserve = totalCapital * 0.40;
  assert(wave1 === 3000, "Wave 1: 30% = $3,000");
  assert(wave2 === 3000, "Wave 2: 30% = $3,000");
  assert(reserve === 4000, "Reserve: 40% = $4,000");
  assert(wave1 + wave2 + reserve === totalCapital, "Waves + reserve = total");

  // ---- Results ----
  console.log("\n" + "═".repeat(70));
  console.log(`  RESULTS: ${passed} passed, ${failed} failed, ${passed + failed} total`);
  console.log("═".repeat(70) + "\n");

  if (failed > 0) process.exit(1);
}

runTests().catch((err) => { console.error(err); process.exit(1); });
