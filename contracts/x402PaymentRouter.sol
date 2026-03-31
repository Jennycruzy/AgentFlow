// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/**
 * @title x402PaymentRouter
 * @notice Routes profit-based payments to agents via the x402 protocol.
 *         Payments are ONLY made from realized profit — never from principal.
 *         Each payment requires a valid ZK finality proof ID.
 *
 * @dev The x402 protocol uses HTTP 402 semantics for machine-to-machine payments.
 *      This contract handles the on-chain settlement side. The facilitator
 *      (off-chain) handles proof verification and payment authorization.
 */
contract x402PaymentRouter is AccessControl, ReentrancyGuard {
    bytes32 public constant ORCHESTRATOR_ROLE = keccak256("ORCHESTRATOR");

    IERC20 public immutable mUSD;
    IERC20 public immutable mntToken;

    // Profit shares in basis points (out of 10000)
    uint16 public constant USER_SHARE = 7000;
    uint16 public constant ANALYSIS_SHARE = 500;
    uint16 public constant TRADING_SHARE = 1000;
    uint16 public constant YIELD_SHARE = 1000;
    uint16 public constant ORCHESTRATOR_SHARE = 500;
    uint16 public constant MNT_REWARD_SHARE = 500;    // 5% → MNT rewards
    uint16 public constant GOVERNANCE_SHARE = 200;     // 2% → governance

    struct PaymentRecord {
        bytes32 paymentId;
        address from;
        address to;
        uint256 amount;
        bool isMNT;            // true = MNT payment, false = mUSD
        bytes32 zkProofId;
        uint256 timestamp;
    }

    PaymentRecord[] public payments;
    uint256 public totalMuSDDistributed;
    uint256 public totalMNTDistributed;

    event ProfitDistributed(
        uint256 indexed depositId,
        uint256 totalProfit,
        bytes32 zkProofId,
        uint256 timestamp
    );
    event AgentPaid(
        address indexed agent,
        uint256 amount,
        bool isMNT,
        bytes32 zkProofId
    );

    constructor(address _mUSD, address _mntToken) {
        mUSD = IERC20(_mUSD);
        mntToken = IERC20(_mntToken);
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    /**
     * @notice Distribute realized profit to all agents and user.
     * @param depositId The deposit this profit belongs to
     * @param totalProfit ZK-finalized profit amount (in mUSD)
     * @param user User address to receive their share
     * @param analysisAgent Analysis agent address
     * @param tradingAgent Trading agent address
     * @param yieldAgent Yield agent address
     * @param orchestrator Orchestrator agent address
     * @param zkProofId SP1 proof ID attesting the profit is finalized
     */
    function distributeProfits(
        uint256 depositId,
        uint256 totalProfit,
        address user,
        address analysisAgent,
        address tradingAgent,
        address yieldAgent,
        address orchestrator,
        bytes32 zkProofId
    ) external onlyRole(ORCHESTRATOR_ROLE) nonReentrant {
        require(totalProfit > 0, "No profit");
        require(zkProofId != bytes32(0), "ZK proof required");

        // Calculate shares
        uint256 userAmount = (totalProfit * USER_SHARE) / 10000;
        uint256 analysisAmount = (totalProfit * ANALYSIS_SHARE) / 10000;
        uint256 tradingAmount = (totalProfit * TRADING_SHARE) / 10000;
        uint256 yieldAmount = (totalProfit * YIELD_SHARE) / 10000;
        uint256 orchAmount = (totalProfit * ORCHESTRATOR_SHARE) / 10000;

        // Execute mUSD transfers
        mUSD.transfer(user, userAmount);
        mUSD.transfer(analysisAgent, analysisAmount);
        mUSD.transfer(tradingAgent, tradingAmount);
        mUSD.transfer(yieldAgent, yieldAmount);
        mUSD.transfer(orchestrator, orchAmount);

        totalMuSDDistributed += totalProfit;

        // Record payments
        _recordPayment(orchestrator, analysisAgent, analysisAmount, false, zkProofId);
        _recordPayment(orchestrator, tradingAgent, tradingAmount, false, zkProofId);
        _recordPayment(orchestrator, yieldAgent, yieldAmount, false, zkProofId);
        _recordPayment(orchestrator, orchestrator, orchAmount, false, zkProofId);

        emit ProfitDistributed(depositId, totalProfit, zkProofId, block.timestamp);
    }

    function _recordPayment(
        address from, address to, uint256 amount, bool isMNT, bytes32 zkProofId
    ) internal {
        payments.push(PaymentRecord({
            paymentId: keccak256(abi.encodePacked(from, to, amount, block.timestamp)),
            from: from,
            to: to,
            amount: amount,
            isMNT: isMNT,
            zkProofId: zkProofId,
            timestamp: block.timestamp
        }));
        emit AgentPaid(to, amount, isMNT, zkProofId);
    }

    function getPaymentCount() external view returns (uint256) {
        return payments.length;
    }
}
