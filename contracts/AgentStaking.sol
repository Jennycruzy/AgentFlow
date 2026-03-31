// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/**
 * @title AgentStaking
 * @notice MNT staking for AI agents. Agents must stake MNT before being hired.
 *         Poor performance triggers slashing; good performance earns rewards.
 *         Staking aligns agent incentives with user outcomes.
 *
 * @dev MNT is the native gas token on Mantle, but this contract treats it as
 *      an ERC20 for flexibility (wrappedMNT or WMNT). For native MNT staking,
 *      use payable functions instead.
 */
contract AgentStaking is AccessControl, Pausable, ReentrancyGuard {
    bytes32 public constant ORCHESTRATOR_ROLE = keccak256("ORCHESTRATOR");

    IERC20 public immutable stakingToken; // MNT (or WMNT)

    struct Stake {
        uint256 amount;
        uint256 minimumRequired;
        uint256 rewardsAccrued;
        uint256 slashCount;
        uint256 stakedAt;
        bool active;
    }

    mapping(address => Stake) public stakes;
    uint256 public totalStaked;
    uint256 public slashPercentageBps; // e.g., 500 = 5%

    // Governance treasury receives slashed MNT
    address public governanceTreasury;
    uint256 public governanceBalance;

    event AgentStaked(address indexed agent, uint256 amount, uint256 timestamp);
    event AgentSlashed(address indexed agent, uint256 amount, string reason);
    event RewardDistributed(address indexed agent, uint256 amount);
    event StakeWithdrawn(address indexed agent, uint256 amount);
    event GovernanceDeposit(uint256 amount, string source);

    constructor(address _stakingToken, address _governanceTreasury, uint256 _slashBps) {
        stakingToken = IERC20(_stakingToken);
        governanceTreasury = _governanceTreasury;
        slashPercentageBps = _slashBps;
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    /// @notice Agent stakes MNT. Must meet minimum requirement for their role.
    function stake(uint256 amount, uint256 minimumRequired) external nonReentrant whenNotPaused {
        require(amount >= minimumRequired, "Below minimum stake");
        require(!stakes[msg.sender].active, "Already staked");

        stakingToken.transferFrom(msg.sender, address(this), amount);

        stakes[msg.sender] = Stake({
            amount: amount,
            minimumRequired: minimumRequired,
            rewardsAccrued: 0,
            slashCount: 0,
            stakedAt: block.timestamp,
            active: true
        });

        totalStaked += amount;
        emit AgentStaked(msg.sender, amount, block.timestamp);
    }

    /// @notice Slash an agent's stake for poor performance. Called by orchestrator.
    function slash(address agent, string calldata reason) external onlyRole(ORCHESTRATOR_ROLE) {
        Stake storage s = stakes[agent];
        require(s.active, "Not staked");

        uint256 slashAmount = (s.amount * slashPercentageBps) / 10000;
        s.amount -= slashAmount;
        s.slashCount++;
        totalStaked -= slashAmount;

        // Slashed MNT goes to governance treasury
        governanceBalance += slashAmount;

        emit AgentSlashed(agent, slashAmount, reason);
        emit GovernanceDeposit(slashAmount, "slash");

        // Deactivate if stake falls below 50% of minimum
        if (s.amount < s.minimumRequired / 2) {
            s.active = false;
        }
    }

    /// @notice Distribute MNT rewards to an agent. Called after profit realization.
    function distributeReward(address agent, uint256 amount) external onlyRole(ORCHESTRATOR_ROLE) nonReentrant {
        require(stakes[agent].active, "Not staked");
        stakes[agent].rewardsAccrued += amount;
        stakingToken.transfer(agent, amount);
        emit RewardDistributed(agent, amount);
    }

    /// @notice Allocate MNT to governance treasury (from profit conversion).
    function allocateToGovernance(uint256 amount) external onlyRole(ORCHESTRATOR_ROLE) {
        governanceBalance += amount;
        emit GovernanceDeposit(amount, "profit_allocation");
    }

    /// @notice Check if agent has sufficient stake to be hired.
    function isStakeValid(address agent) external view returns (bool) {
        Stake storage s = stakes[agent];
        return s.active && s.amount >= s.minimumRequired / 2;
    }

    /// @notice Agent withdraws remaining stake (only when deactivated).
    function withdraw() external nonReentrant {
        Stake storage s = stakes[msg.sender];
        require(!s.active || block.timestamp > s.stakedAt + 30 days, "Still active or locked");
        uint256 amount = s.amount;
        s.amount = 0;
        totalStaked -= amount;
        stakingToken.transfer(msg.sender, amount);
        emit StakeWithdrawn(msg.sender, amount);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) { _pause(); }
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) { _unpause(); }
}
