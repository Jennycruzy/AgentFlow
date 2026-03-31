// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";

/**
 * @title ZkFinalityVerifier
 * @notice On-chain verification of Mantle OP Succinct SP1 ZK proofs.
 *         Other contracts call `requireFinality()` before state transitions.
 *
 * @dev In production, this contract would interface with Mantle's L2OutputOracle
 *      on Ethereum L1 to verify that a given L2 block has been proven via SP1.
 *      For this prototype, finality is recorded by the orchestrator after
 *      off-chain verification with the Succinct prover network.
 */
contract ZkFinalityVerifier is AccessControl {
    bytes32 public constant PROVER_ROLE = keccak256("PROVER");

    struct FinalityRecord {
        bytes32 l2BlockHash;
        bytes32 l1SettlementTx;
        bytes32 sp1ProofId;
        uint256 blockNumber;
        uint256 finalizedAt;
        uint256 proverCostWei;     // proving cost in wei
    }

    // blockNumber → finality record
    mapping(uint256 => FinalityRecord) public finalityRecords;
    uint256 public totalProofsVerified;
    uint256 public totalProvingCost;

    event BlockFinalized(
        uint256 indexed blockNumber,
        bytes32 sp1ProofId,
        bytes32 l1SettlementTx,
        uint256 timestamp
    );
    event FinalityCheckPassed(uint256 indexed blockNumber, bytes32 operation);
    event FinalityCheckFailed(uint256 indexed blockNumber, bytes32 operation);

    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    /// @notice Record that a block has been zk-finalized. Called by the prover service.
    function recordFinality(
        uint256 blockNumber,
        bytes32 l2BlockHash,
        bytes32 l1SettlementTx,
        bytes32 sp1ProofId,
        uint256 proverCostWei
    ) external onlyRole(PROVER_ROLE) {
        require(finalityRecords[blockNumber].finalizedAt == 0, "Already finalized");

        finalityRecords[blockNumber] = FinalityRecord({
            l2BlockHash: l2BlockHash,
            l1SettlementTx: l1SettlementTx,
            sp1ProofId: sp1ProofId,
            blockNumber: blockNumber,
            finalizedAt: block.timestamp,
            proverCostWei: proverCostWei
        });

        totalProofsVerified++;
        totalProvingCost += proverCostWei;

        emit BlockFinalized(blockNumber, sp1ProofId, l1SettlementTx, block.timestamp);
    }

    /// @notice Check if a block is finalized. Returns true if SP1 proof exists.
    function isFinalized(uint256 blockNumber) external view returns (bool) {
        return finalityRecords[blockNumber].finalizedAt > 0;
    }

    /// @notice Require finality before proceeding. Reverts if not finalized.
    function requireFinality(uint256 blockNumber, bytes32 operation) external {
        if (finalityRecords[blockNumber].finalizedAt > 0) {
            emit FinalityCheckPassed(blockNumber, operation);
        } else {
            emit FinalityCheckFailed(blockNumber, operation);
            revert("Block not zk-finalized");
        }
    }

    /// @notice Get the SP1 proof ID for a finalized block.
    function getProofId(uint256 blockNumber) external view returns (bytes32) {
        return finalityRecords[blockNumber].sp1ProofId;
    }
}
