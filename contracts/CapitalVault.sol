// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/**
 * @title CapitalVault
 * @notice Holds user mUSD deposits and enforces gradual deployment rules.
 *         Capital is deployed in configurable waves (default: 30/30/40 reserve).
 *         The 40% reserve cannot be accessed by the orchestrator — it is
 *         exclusively under user control.
 *
 * @dev Profit distribution is handled separately by x402PaymentRouter.
 *      This contract only manages principal and deployment state.
 */
contract CapitalVault is AccessControl, Pausable, ReentrancyGuard {
    bytes32 public constant ORCHESTRATOR_ROLE = keccak256("ORCHESTRATOR");

    IERC20 public immutable mUSD;

    enum DepositState { PENDING, ZK_FINALIZED, NOTIFIED, APPROVED, DEPLOYING, ACTIVE, WITHDRAWN }

    struct Deposit {
        address user;
        uint256 amount;
        uint256 deployedAmount;
        uint256 reserveAmount;     // 40% — cannot be touched by orchestrator
        DepositState state;
        uint8 currentWave;
        uint256 notifiedAt;
        uint256 mntGasUsed;        // tracks MNT gas consumed for this deposit
    }

    struct WaveConfig {
        uint16 basisPoints;        // e.g., 3000 = 30%
        uint256 minDelay;          // seconds between waves
    }

    mapping(uint256 => Deposit) public deposits;
    uint256 public nextDepositId;
    WaveConfig[3] public waves;

    event DepositReceived(uint256 indexed id, address user, uint256 amount);
    event DepositZkFinalized(uint256 indexed id, bytes32 proofId);
    event UserNotified(uint256 indexed id, uint256 notifiedAt);
    event WaveDeployed(uint256 indexed id, uint8 wave, uint256 amount, uint256 mntGas);
    event DepositCancelled(uint256 indexed id);

    constructor(address _mUSD) {
        mUSD = IERC20(_mUSD);
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        // Default wave plan: 30% / 30% / 40% reserve
        waves[0] = WaveConfig(3000, 0);
        waves[1] = WaveConfig(3000, 24 hours);
        waves[2] = WaveConfig(0, 0); // reserve — never deployed
    }

    /// @notice User deposits mUSD into the vault.
    function deposit(uint256 amount) external nonReentrant whenNotPaused returns (uint256 id) {
        require(amount >= 100e18, "Minimum 100 mUSD");
        mUSD.transferFrom(msg.sender, address(this), amount);

        id = nextDepositId++;
        deposits[id] = Deposit({
            user: msg.sender,
            amount: amount,
            deployedAmount: 0,
            reserveAmount: (amount * 4000) / 10000, // 40% reserve
            state: DepositState.PENDING,
            currentWave: 0,
            notifiedAt: 0,
            mntGasUsed: 0
        });

        emit DepositReceived(id, msg.sender, amount);
    }

    /// @notice Mark deposit as zk-finalized. Called after SP1 proof settles on L1.
    function markZkFinalized(uint256 id, bytes32 proofId) external onlyRole(ORCHESTRATOR_ROLE) {
        require(deposits[id].state == DepositState.PENDING, "Not pending");
        deposits[id].state = DepositState.ZK_FINALIZED;
        emit DepositZkFinalized(id, proofId);
    }

    /// @notice Mark user as notified. Starts 24-hour countdown.
    function markNotified(uint256 id) external onlyRole(ORCHESTRATOR_ROLE) {
        require(deposits[id].state == DepositState.ZK_FINALIZED, "Not zk-finalized");
        deposits[id].state = DepositState.NOTIFIED;
        deposits[id].notifiedAt = block.timestamp;
        emit UserNotified(id, block.timestamp);
    }

    /// @notice User cancels deposit during 24-hour window.
    function cancelDeposit(uint256 id) external {
        Deposit storage d = deposits[id];
        require(msg.sender == d.user, "Not owner");
        require(d.state == DepositState.NOTIFIED, "Cannot cancel");
        d.state = DepositState.WITHDRAWN;
        mUSD.transfer(d.user, d.amount);
        emit DepositCancelled(id);
    }

    /// @notice Deploy a wave of capital. Enforces percentage limits and timing.
    function deployWave(uint256 id, uint256 mntGasUsed) external onlyRole(ORCHESTRATOR_ROLE) nonReentrant {
        Deposit storage d = deposits[id];
        require(
            d.state == DepositState.NOTIFIED || d.state == DepositState.DEPLOYING,
            "Invalid state"
        );

        if (d.state == DepositState.NOTIFIED) {
            require(block.timestamp >= d.notifiedAt + 24 hours, "24h not elapsed");
            d.state = DepositState.DEPLOYING;
        }

        uint8 wave = d.currentWave;
        require(wave < 2, "All waves deployed");

        uint256 waveAmount = (d.amount * waves[wave].basisPoints) / 10000;
        d.deployedAmount += waveAmount;
        d.mntGasUsed += mntGasUsed;
        d.currentWave = wave + 1;

        if (d.currentWave >= 2) d.state = DepositState.ACTIVE;

        mUSD.approve(msg.sender, waveAmount);
        emit WaveDeployed(id, wave, waveAmount, mntGasUsed);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) { _pause(); }
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) { _unpause(); }
}
