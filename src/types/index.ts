// ============================================================================
// types/index.ts — Master type definitions for the Agent Economy v2
// ============================================================================
// Integrates: MNT token economics, agent staking, ZK finality gating,
// x402 payments, gradual capital deployment, governance allocation.
// ============================================================================

export type AgentRole = "orchestrator" | "analysis" | "trading" | "yield";

export type DepositState =
  | "PENDING"
  | "AWAITING_ZK_FINALITY"
  | "ZK_FINALIZED"
  | "NOTIFIED"
  | "AWAITING_APPROVAL"
  | "APPROVED"
  | "WAVE_1_DEPLOYING"
  | "WAVE_1_ZK_FINALIZED"
  | "WAVE_2_DEPLOYING"
  | "WAVE_2_ZK_FINALIZED"
  | "ACTIVE"
  | "REBALANCING"
  | "WITHDRAWN";

// ---- ZK Finality ----

export type ZkFinalityStatus = "UNFINALIZED" | "PROVING" | "PROOF_SUBMITTED" | "FINALIZED";

export interface ZkFinalityAttestation {
  txHash: string;
  blockNumber: number;
  l2BlockHash: string;
  l1SettlementTxHash: string | null;
  proofId: string;
  status: ZkFinalityStatus;
  provedAt: number | null;
  finalizedAt: number | null;
  proverCost: number;
}

export type ZkGatedOperation =
  | "DEPOSIT_CONFIRMATION"
  | "AGENT_HIRE"
  | "WAVE_DEPLOYMENT"
  | "REBALANCE_EXECUTION"
  | "PROFIT_DISTRIBUTION"
  | "X402_PAYMENT"
  | "MNT_STAKE_UPDATE";

export interface ZkFinalityCheckpoint {
  checkpointId: string;
  depositId: string;
  operation: ZkGatedOperation;
  attestation: ZkFinalityAttestation;
  gatePassedAt: number | null;
  blockedDuration: number;
}

// ---- MNT Token Economics ----

export interface MntGasReserve {
  balanceMNT: number;
  estimatedCostPerAction: number;
  reservedForActions: number;
  lastTopUpAt: number;
}

export interface AgentStake {
  agentRole: AgentRole;
  wallet: string;
  stakedMNT: number;
  minimumStake: number;
  slashCount: number;
  rewardAccrued: number;
  stakedAt: number;
  lastPerformanceCheck: number;
  performanceScore: number; // 0-100
}

export interface MntRewardDistribution {
  depositId: string;
  cycle: number;
  stablecoinDistributed: number;
  mntConverted: number;           // small % converted to MNT
  mntRewards: {
    role: AgentRole;
    amount: number;
    reason: "performance" | "profit_share";
  }[];
  governanceAllocation: number;   // MNT sent to governance treasury
  timestamp: number;
  zkProofId: string;
}

export interface GovernanceTreasury {
  balanceMNT: number;
  totalAllocated: number;
  allocations: { amount: number; timestamp: number; depositId: string }[];
}

// ---- Core Deposit ----

export interface Deposit {
  id: string;
  userAddress: string;
  amount: number;
  state: DepositState;
  deployedAmount: number;
  reserveAmount: number;
  profitAccrued: number;
  notifiedAt: number | null;
  approvedAt: number | null;
  waves: WaveRecord[];
  positions: Position[];
  createdAt: number;
  depositBlockNumber: number;
  depositTxHash: string;
  zkFinality: ZkFinalityAttestation | null;
  zkCheckpoints: ZkFinalityCheckpoint[];
  mntGasUsed: number;            // total MNT gas consumed
}

export interface WaveRecord {
  waveNumber: number;
  amount: number;
  percentage: number;
  deployedAt: number;
  txHash: string;
  zkFinality: ZkFinalityAttestation | null;
  gasUsedMNT: number;
}

export interface Position {
  protocol: string;
  pool: string;
  depositedAmount: number;
  currentValue: number;
  entryAPY: number;
  currentAPY: number;
  deployedAt: number;
  lastZkFinalizedValue: number;
  lastZkFinalizedAt: number;
  involvesMNT: boolean;          // true if MNT pair or MNT rewards
}

// ---- Agent Communication ----

export interface AnalysisRequest {
  requestId: string;
  depositId: string;
  capitalAvailable: number;
  riskTolerance: "conservative" | "moderate" | "aggressive";
  zkAttested: boolean;
  includeMntStrategies: boolean;
}

export interface ProtocolOpportunity {
  protocol: string;
  pool: string;
  currentAPY: number;
  tvl: number;
  riskScore: number;
  auditStatus: "audited" | "unaudited";
  involvesMNT: boolean;
}

export interface AllocationPlan {
  protocol: string;
  pool: string;
  percentage: number;
  expectedAPY: number;
  amountUSD: number;
}

export interface AnalysisResponse {
  requestId: string;
  depositId: string;
  opportunities: ProtocolOpportunity[];
  recommendedAllocations: AllocationPlan[];
  mntOpportunities: ProtocolOpportunity[];
  blendedAPY: number;
  riskSummary: string;
  timestamp: number;
}

export interface TradeRequest {
  requestId: string;
  depositId: string;
  waveNumber: number;
  allocations: AllocationPlan[];
  maxSlippageBps: number;
  zkFinalityRequired: boolean;
  depositZkAttestation: ZkFinalityAttestation;
}

export interface TradeExecution {
  protocol: string;
  pool: string;
  amountIn: number;
  amountOut: number;
  slippageBps: number;
  txHash: string;
  status: "success" | "failed";
  gasUsedMNT: number;
}

export interface TradeResponse {
  requestId: string;
  depositId: string;
  waveNumber: number;
  executions: TradeExecution[];
  totalDeployed: number;
  totalGasCostMNT: number;
  timestamp: number;
  pendingZkFinality: boolean;
}

export interface YieldCheckRequest {
  requestId: string;
  depositId: string;
  positions: Position[];
  onlyZkFinalized: boolean;
  trackMntRewards: boolean;
}

export interface YieldSnapshot {
  requestId: string;
  depositId: string;
  positions: Position[];
  totalCurrentValue: number;
  totalProfit: number;
  zkFinalizedProfit: number;
  mntRewardsAccrued: number;
  compoundedRewards: number;
  rebalanceNeeded: boolean;
  rebalanceReason?: string;
  timestamp: number;
}

// ---- x402 Payments ----

export interface X402PaymentRequest {
  paymentId: string;
  version: "2";
  fromAgent: AgentRole;
  toAgent: AgentRole;
  toWallet: string;
  amount: number;
  currency: "mUSD" | "MNT";
  network: "mantle";
  taskReference: string;
  depositId: string;
  profitBasisPoints: number;
  description: string;
  zkFinalityProof: string;
}

export interface X402PaymentReceipt {
  paymentId: string;
  txHash: string;
  amount: number;
  currency: "mUSD" | "MNT";
  fromWallet: string;
  toWallet: string;
  settledAt: number;
  facilitator: string;
  httpStatus: 200 | 402;
  taskReference: string;
  zkVerified: boolean;
}

export interface X402PaymentTerms {
  httpStatus: 402;
  payTo: string;
  amount: number;
  currency: "mUSD" | "MNT";
  network: "mantle";
  description: string;
  expiresAt: number;
}

// ---- Profit Distribution ----

export interface ProfitDistribution {
  depositId: string;
  grossProfit: number;
  zkFinalizedProfit: number;
  stablecoinDistributions: {
    role: AgentRole | "user";
    wallet: string;
    amount: number;
    basisPoints: number;
    paymentId: string;
  }[];
  mntIncentives: MntRewardDistribution;
  userReturn: number;
  timestamp: number;
  zkProofId: string;
}

// ---- Config ----

export interface SystemConfig {
  safetyDelayMs: number;
  wavePlan: { percentage: number; delayMs: number }[];
  profitShares: Record<AgentRole, number>;
  userShareBps: number;
  maxSlippageBps: number;
  yieldCheckIntervalMs: number;
  profitDistributionIntervalMs: number;
  agentWallets: Record<AgentRole, string>;
  mantleRpcUrl: string;
  x402FacilitatorUrl: string;
  zkFinalityTimeoutMs: number;
  zkProvingDelayMs: number;
  zkL1SettlementDelayMs: number;
  zkProverNetworkUrl: string;
  // MNT economics
  mntGasReserveTarget: number;
  mntStakeRequirements: Record<AgentRole, number>;
  mntRewardRatioBps: number;       // % of profit converted to MNT (e.g., 500 = 5%)
  mntGovernanceAllocBps: number;   // % of profit to governance (e.g., 200 = 2%)
  mntSlashPercentage: number;      // % of stake slashed on poor performance
  mntPriceUSD: number;             // simulated MNT/USD price
}
