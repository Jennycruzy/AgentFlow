// ============================================================================
// services/walletMonitor.ts — Wallet Deposit Monitor (v2)
// ============================================================================

import { v4 as uuid } from "uuid";
import { Deposit } from "../types";

type DepositCallback = (deposit: Deposit) => void;

export class WalletMonitor {
  private callback: DepositCallback | null = null;
  private monitoredAddress: string;
  private isRunning = false;
  private blockNumber = 12_450_000;

  constructor(walletAddress: string) {
    this.monitoredAddress = walletAddress;
    console.log(`  🔭 Wallet monitor: ${walletAddress.slice(0, 14)}...`);
  }

  onDeposit(cb: DepositCallback): void { this.callback = cb; }
  start(): void { this.isRunning = true; console.log(`  🟢 Monitor active\n`); }
  stop(): void { this.isRunning = false; console.log(`  🔴 Monitor stopped\n`); }

  async simulateDeposit(userAddress: string, amount: number): Promise<Deposit> {
    const bn = this.blockNumber++;
    const tx = `0x${this.hex(64)}`;
    const deposit: Deposit = {
      id: `dep_${uuid().slice(0, 8)}`,
      userAddress, amount, state: "PENDING",
      deployedAmount: 0, reserveAmount: 0, profitAccrued: 0,
      notifiedAt: null, approvedAt: null,
      waves: [], positions: [], createdAt: Date.now(),
      depositBlockNumber: bn, depositTxHash: tx,
      zkFinality: null, zkCheckpoints: [], mntGasUsed: 0,
    };
    console.log("┌" + "─".repeat(76) + "┐");
    console.log(`│  DEPOSIT DETECTED`.padEnd(77) + "│");
    console.log("├" + "─".repeat(76) + "┤");
    console.log(`│  ID:     ${deposit.id}`.padEnd(77) + "│");
    console.log(`│  From:   ${userAddress.slice(0, 42)}`.padEnd(77) + "│");
    console.log(`│  Amount: ${amount.toFixed(2)} mUSD`.padEnd(77) + "│");
    console.log(`│  Block:  ${bn}`.padEnd(77) + "│");
    console.log("└" + "─".repeat(76) + "┘\n");
    if (this.callback) this.callback(deposit);
    return deposit;
  }

  private hex(n: number): string {
    const c = "0123456789abcdef";
    let r = "";
    for (let i = 0; i < n; i++) r += c[Math.floor(Math.random() * 16)];
    return r;
  }
}
