// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";

/**
 * @title AgentRegistry
 * @notice Registers and manages AI agents in the autonomous economy.
 *         Each agent has a role, wallet, reputation score, and active status.
 *         Only the ADMIN can register agents; the ORCHESTRATOR can update stats.
 */
contract AgentRegistry is AccessControl, Pausable {
    bytes32 public constant ORCHESTRATOR_ROLE = keccak256("ORCHESTRATOR");

    enum AgentRole { ANALYSIS, TRADING, YIELD, ORCHESTRATOR }

    struct Agent {
        address wallet;
        AgentRole role;
        uint256 tasksCompleted;
        uint256 totalEarned;
        uint256 reputationScore; // 0-10000 basis points
        bool active;
        uint256 registeredAt;
    }

    mapping(address => Agent) public agents;
    mapping(AgentRole => address[]) public agentsByRole;
    uint256 public totalAgents;

    event AgentRegistered(address indexed wallet, AgentRole role, uint256 timestamp);
    event AgentDeactivated(address indexed wallet, uint256 timestamp);
    event ReputationUpdated(address indexed wallet, uint256 newScore, string reason);
    event TaskCompleted(address indexed wallet, uint256 totalTasks);

    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    /// @notice Register a new agent. Requires ADMIN role.
    function registerAgent(address wallet, AgentRole role) external onlyRole(DEFAULT_ADMIN_ROLE) whenNotPaused {
        require(agents[wallet].wallet == address(0), "Already registered");
        require(wallet != address(0), "Zero address");

        agents[wallet] = Agent({
            wallet: wallet,
            role: role,
            tasksCompleted: 0,
            totalEarned: 0,
            reputationScore: 5000, // start at 50%
            active: true,
            registeredAt: block.timestamp
        });

        agentsByRole[role].push(wallet);
        totalAgents++;

        emit AgentRegistered(wallet, role, block.timestamp);
    }

    /// @notice Record task completion. Called by orchestrator after successful execution.
    function recordTaskCompletion(address wallet) external onlyRole(ORCHESTRATOR_ROLE) {
        require(agents[wallet].active, "Agent not active");
        agents[wallet].tasksCompleted++;
        emit TaskCompleted(wallet, agents[wallet].tasksCompleted);
    }

    /// @notice Update reputation. Positive delta for good performance, negative for failures.
    function updateReputation(address wallet, int256 delta, string calldata reason)
        external onlyRole(ORCHESTRATOR_ROLE)
    {
        Agent storage a = agents[wallet];
        require(a.active, "Agent not active");

        if (delta > 0) {
            a.reputationScore = _min(a.reputationScore + uint256(delta), 10000);
        } else {
            uint256 absDelta = uint256(-delta);
            a.reputationScore = a.reputationScore > absDelta ? a.reputationScore - absDelta : 0;
        }

        emit ReputationUpdated(wallet, a.reputationScore, reason);
    }

    /// @notice Deactivate an agent (e.g., after excessive slashing).
    function deactivateAgent(address wallet) external onlyRole(DEFAULT_ADMIN_ROLE) {
        agents[wallet].active = false;
        emit AgentDeactivated(wallet, block.timestamp);
    }

    /// @notice Check if an agent is active and above minimum reputation.
    function isEligible(address wallet, uint256 minReputation) external view returns (bool) {
        Agent storage a = agents[wallet];
        return a.active && a.reputationScore >= minReputation;
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) { _pause(); }
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) { _unpause(); }

    function _min(uint256 a, uint256 b) internal pure returns (uint256) {
        return a < b ? a : b;
    }
}
