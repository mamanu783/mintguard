// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Test double for the signature precompile at `0x…0a01`. The EVM cannot check ML-DSA-87, so the test
/// checks each signature in TypeScript first and registers it here by its digest; only registered
/// `(pubkey, signature, message)` triples verify. `setBroken` makes every check revert.
contract MockPqcVerify {
    mapping(bytes32 => bool) private _accepted;
    bool private _broken;

    function accept(bytes32 digest) external {
        _accepted[digest] = true;
    }

    function setBroken(bool value) external {
        _broken = value;
    }

    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external
        view
        returns (bool valid)
    {
        require(!_broken, "verify is broken");
        return _accepted[keccak256(abi.encode(pubkey, signature, message))];
    }
}
