// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";

/**
 * @title OrchestratorRegistry
 * @notice Manages orchestrator instances that coordinate the agent economy.
 *         Each orchestrator has a bounded scope (max deposits, max capital)
 *         and must maintain a minimum MNT gas reserve before activation.
 *
 * @dev Multiple orchestrators can run concurrently for different vaults.
 *      The registry enforces that only registered, active orchestrators
 *      can call privileged functions on CapitalVault, AgentStaking, and
 *      x402PaymentRouter.
 */
contract OrchestratorRegistry is AccessControl, Pausable {
    struct Orchestrator {
        address wallet;
        uint256 maxDeposits;
        uint256 maxCapitalUSD;       // 18 decimals
        uint256 activeDeposits;
        uint256 totalCapitalManaged;
        uint256 mntGasReserve;       // MNT reserved for gas
        bool active;
        uint256 registeredAt;
    }

    mapping(address => Orchestrator) public orchestrators;
    address[] public orchestratorList;
    uint256 public minimumGasReserve;  // minimum MNT required

    event OrchestratorRegistered(address indexed wallet, uint256 maxDeposits, uint256 maxCapital);
    event OrchestratorActivated(address indexed wallet, uint256 gasReserve);
    event OrchestratorDeactivated(address indexed wallet, string reason);
    event GasReserveUpdated(address indexed wallet, uint256 newBalance);

    constructor(uint256 _minimumGasReserve) {
        minimumGasReserve = _minimumGasReserve;
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    /// @notice Register a new orchestrator with bounded scope.
    function register(
        address wallet,
        uint256 maxDeposits,
        uint256 maxCapitalUSD
    ) external onlyRole(DEFAULT_ADMIN_ROLE) whenNotPaused {
        require(orchestrators[wallet].wallet == address(0), "Already registered");
        require(wallet != address(0), "Zero address");

        orchestrators[wallet] = Orchestrator({
            wallet: wallet,
            maxDeposits: maxDeposits,
            maxCapitalUSD: maxCapitalUSD,
            activeDeposits: 0,
            totalCapitalManaged: 0,
            mntGasReserve: 0,
            active: false,
            registeredAt: block.timestamp
        });

        orchestratorList.push(wallet);
        emit OrchestratorRegistered(wallet, maxDeposits, maxCapitalUSD);
    }

    /// @notice Activate orchestrator after funding gas reserve.
    function activate(address wallet) external onlyRole(DEFAULT_ADMIN_ROLE) {
        Orchestrator storage o = orchestrators[wallet];
        require(o.wallet != address(0), "Not registered");
        require(o.mntGasReserve >= minimumGasReserve, "Insufficient gas reserve");
        o.active = true;
        emit OrchestratorActivated(wallet, o.mntGasReserve);
    }

    /// @notice Fund MNT gas reserve for an orchestrator.
    function fundGasReserve(address wallet) external payable {
        Orchestrator storage o = orchestrators[wallet];
        require(o.wallet != address(0), "Not registered");
        o.mntGasReserve += msg.value;
        emit GasReserveUpdated(wallet, o.mntGasReserve);
    }

    /// @notice Record that orchestrator took on a new deposit.
    function recordDeposit(address wallet, uint256 capitalUSD)
        external onlyRole(DEFAULT_ADMIN_ROLE)
    {
        Orchestrator storage o = orchestrators[wallet];
        require(o.active, "Not active");
        require(o.activeDeposits < o.maxDeposits, "Max deposits reached");
        require(o.totalCapitalManaged + capitalUSD <= o.maxCapitalUSD, "Capital limit");
        o.activeDeposits++;
        o.totalCapitalManaged += capitalUSD;
    }

    /// @notice Check if orchestrator can accept a new deposit.
    function canAcceptDeposit(address wallet, uint256 capitalUSD) external view returns (bool) {
        Orchestrator storage o = orchestrators[wallet];
        return o.active &&
            o.activeDeposits < o.maxDeposits &&
            o.totalCapitalManaged + capitalUSD <= o.maxCapitalUSD &&
            o.mntGasReserve >= minimumGasReserve;
    }

    /// @notice Deactivate orchestrator.
    function deactivate(address wallet, string calldata reason)
        external onlyRole(DEFAULT_ADMIN_ROLE)
    {
        orchestrators[wallet].active = false;
        emit OrchestratorDeactivated(wallet, reason);
    }

    function getOrchestratorCount() external view returns (uint256) {
        return orchestratorList.length;
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) { _pause(); }
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) { _unpause(); }
}
