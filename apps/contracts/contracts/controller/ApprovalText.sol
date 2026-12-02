// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

/// @title ApprovalText
/// @notice Builds the pipe-separated texts officers sign. Numbers are plain decimals and addresses lowercase
/// hex, so the browser can build the same bytes and the two are compared in tests.
library ApprovalText {
    function number(uint256 value) internal pure returns (string memory) {
        return Strings.toString(value);
    }

    /// @dev `0x` and 40 lowercase hex digits.
    function account(address value) internal pure returns (string memory) {
        return Strings.toHexString(value);
    }

    function join(string[] memory parts) internal pure returns (string memory) {
        bytes memory out;
        for (uint256 i = 0; i < parts.length; ++i) {
            out = i == 0 ? bytes(parts[0]) : bytes.concat(out, "|", bytes(parts[i]));
        }
        return string(out);
    }
}
