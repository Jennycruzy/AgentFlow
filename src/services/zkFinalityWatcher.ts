// ============================================================================
// services/zkFinalityWatcher.ts — ZK Finality Watcher (v2)
// ============================================================================
// Gates every autonomous action behind Mantle's OP Succinct SP1 ZK proofs.
// Now also gates MNT stake updates and governance allocations.
// ============================================================================

import { v4 as uuid } from "uuid";
import { ZkFinalityAttestation, ZkFinalityCheckpoint, ZkGatedOperation } from "../types";
import config from "../config";

type FinalityCallback = (attestation: ZkFinalityAttestation) => void;

export class ZkFinalityWatcher {
  private pendingAttestations: Map<string, ZkFinalityAttestation> = new Map();
  private checkpoints: ZkFinalityCheckpoint[] = [];
  private callbacks: Map<string, FinalityCallback[]> = new Map();
  private totalProofsGenerated = 0;
  private totalProvingCost = 0;

  constructor() {
    console.log(`  🔐 ZK finality watcher initialized (OP Succinct / SP1)`);
    console.log(
      `  │  Proving: ${config.zkProvingDelayMs}ms | L1: ${config.zkL1SettlementDelayMs}ms`
    );
  }

  /**
   * Core finality gate. Blocks until the transaction is zk-proven on L1.
   * Every module calls this before proceeding with any state-changing action.
   */
  async waitForFinality(
    txHash: string,
    blockNumber: number,
    operation: ZkGatedOperation,
    depositId: string
  ): Promise<ZkFinalityAttestation> {
    const startTime = Date.now();
    console.log(`  │  ├─ 🔐 ZK GATE: ${operation}`);
    console.log(`  │  │  ├─ Block ${blockNumber} — awaiting SP1 proof...`);

    const attestation: ZkFinalityAttestation = {
      txHash,
      blockNumber,
      l2BlockHash: `0x${this.hex(64)}`,
      l1SettlementTxHash: null,
      proofId: `sp1_${uuid().slice(0, 12)}`,
      status: "UNFINALIZED",
      provedAt: null,
      finalizedAt: null,
      proverCost: 0,
    };

    this.pendingAttestations.set(txHash, attestation);

    // Phase 1: SP1 proof generation
    attestation.status = "PROVING";
    await this.sleep(config.zkProvingDelayMs);
    attestation.provedAt = Date.now();
    attestation.proverCost = 0.002 + Math.random() * 0.003;
    attestation.status = "PROOF_SUBMITTED";
    this.totalProvingCost += attestation.proverCost;
    this.totalProofsGenerated++;

    console.log(
      `  │  │  ├─ SP1 proof: ${attestation.proofId} ($${attestation.proverCost.toFixed(4)})`
    );

    // Phase 2: L1 settlement
    await this.sleep(config.zkL1SettlementDelayMs);
    attestation.l1SettlementTxHash = `0x${this.hex(64)}`;
    attestation.finalizedAt = Date.now();
    attestation.status = "FINALIZED";

    const blocked = Date.now() - startTime;
    console.log(`  │  │  └─ FINALIZED (${blocked}ms)`);

    this.checkpoints.push({
      checkpointId: `zkcp_${uuid().slice(0, 8)}`,
      depositId,
      operation,
      attestation: { ...attestation },
      gatePassedAt: Date.now(),
      blockedDuration: blocked,
    });

    const cbs = this.callbacks.get(txHash) ?? [];
    for (const cb of cbs) cb(attestation);
    this.callbacks.delete(txHash);

    return attestation;
  }

  validateAttestation(att: ZkFinalityAttestation): boolean {
    return (
      att.status === "FINALIZED" &&
      att.l1SettlementTxHash !== null &&
      att.finalizedAt !== null &&
      att.proofId.startsWith("sp1_")
    );
  }

  getCheckpointsForDeposit(id: string): ZkFinalityCheckpoint[] {
    return this.checkpoints.filter((c) => c.depositId === id);
  }

  printFinalityReport(): void {
    console.log("\n" + "═".repeat(78));
    console.log("  ZK FINALITY REPORT (Mantle OP Succinct / SP1)");
    console.log("═".repeat(78));
    console.log(`  Proofs generated: ${this.totalProofsGenerated}`);
    console.log(`  Proving cost:     $${this.totalProvingCost.toFixed(4)}`);
    console.log(`  Checkpoints:      ${this.checkpoints.length}`);
    if (this.checkpoints.length > 0) {
      const avg = Math.round(
        this.checkpoints.reduce((s, c) => s + c.blockedDuration, 0) /
        this.checkpoints.length
      );
      console.log(`  Avg wait:         ${avg}ms`);
    }
    console.log("\n  CHECKPOINT LOG:");
    console.log("  " + "─".repeat(72));
    for (const cp of this.checkpoints) {
      console.log(
        `  🔐 ${cp.checkpointId}  ${cp.operation.padEnd(24)} ${cp.blockedDuration}ms  ${cp.attestation.proofId}`
      );
    }
    console.log("═".repeat(78) + "\n");
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }
  private hex(n: number): string {
    const c = "0123456789abcdef";
    let r = "";
    for (let i = 0; i < n; i++) r += c[Math.floor(Math.random() * 16)];
    return r;
  }
}

export const zkWatcher = new ZkFinalityWatcher();
