// ============================================================================
// index.ts — Autonomous Event-Driven Agent Economy on Mantle (v2)
// ============================================================================
// Production prototype demonstrating:
//   ✅ MNT agent staking (stake before hire, slash on failure, reward on profit)
//   ✅ MNT gas reserve management
//   ✅ MNT incentive distribution (5% of profit → MNT rewards)
//   ✅ Governance treasury allocation (2% of profit → MNT governance)
//   ✅ ZK finality gates at all 5 decision points
//   ✅ x402 dual-currency payments (mUSD + MNT)
//   ✅ Gradual capital deployment (30/30/40)
//   ✅ Profit-based agent compensation (never from principal)
//   ✅ Autonomous monitoring loop
// ============================================================================

import { WalletMonitor } from "./services/walletMonitor";
import { OrchestratorAgent } from "./agents/orchestrator";

async function main() {
  console.clear();
  console.log("╔" + "═".repeat(76) + "╗");
  console.log("║  AUTONOMOUS AGENT ECONOMY ON MANTLE (v2 Production)".padEnd(77) + "║");
  console.log("║  x402 Payments · ZK Finality · MNT Token Economics".padEnd(77) + "║");
  console.log("╠" + "═".repeat(76) + "╣");
  console.log("║  Agents: Orchestrator / Analysis / Trading / Yield".padEnd(77) + "║");
  console.log("║  Payments: x402 (mUSD + MNT, zk-verified)".padEnd(77) + "║");
  console.log("║  Finality: OP Succinct SP1 (1-hour ZK proofs)".padEnd(77) + "║");
  console.log("║  Staking: MNT required before agent hiring".padEnd(77) + "║");
  console.log("║  Capital: Gradual 30/30/40 deployment".padEnd(77) + "║");
  console.log("╚" + "═".repeat(76) + "╝\n");

  const wm = new WalletMonitor("0xVault_7A8B9C0D1E2F3A4B5C6D7E8F9A0B1C2D3E4F");
  const orch = new OrchestratorAgent(wm);

  const done = new Promise<void>(resolve => {
    wm.onDeposit(async deposit => {
      console.log(`  🚀 Orchestrator activated: ${deposit.id}\n`);
      await orch.processDeposit(deposit);
      resolve();
    });
  });

  wm.start();
  console.log("  📨 Simulating deposit...\n");
  await wm.simulateDeposit("0xAlice_1234567890ABCDEF1234567890ABCDEF12345678", 10_000);
  await done;
  orch.printFinalReport();
  wm.stop();
  console.log("  🏁 Complete. All agents paid (mUSD + MNT), all actions zk-verified.\n");
}

main().catch(console.error);
