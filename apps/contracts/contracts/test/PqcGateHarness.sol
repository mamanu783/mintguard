// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PqcGate} from "../pqc/PqcGate.sol";
import {ApprovalText} from "../controller/ApprovalText.sol";

/// @notice Exposes the library functions so tests can call them directly.
contract PqcGateHarness {
    function provenKey(address account) external view returns (bytes memory) {
        return PqcGate.provenKey(account);
    }

    function checkApproval(address signer, string calldata chainId, bytes calldata text, bytes calldata signature)
        external
        view
        returns (bytes32)
    {
        return PqcGate.checkApproval(signer, chainId, text, signature);
    }

    function number(uint256 value) external pure returns (string memory) {
        return ApprovalText.number(value);
    }

    function account(address value) external pure returns (string memory) {
        return ApprovalText.account(value);
    }

    function join(string[] calldata parts) external pure returns (string memory) {
        return ApprovalText.join(parts);
    }
}
