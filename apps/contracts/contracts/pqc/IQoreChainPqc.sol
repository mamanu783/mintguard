// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IQoreChainPqc
/// @notice The two post-quantum precompiles QoreChain's EVM exposes: signature check at `0x…0a01` and
/// key lookup at `0x…0a02`.
interface IQoreChainPqc {
    /// @notice Whether `signature` is a valid ML-DSA-87 signature by `pubkey` over `message`.
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external
        view
        returns (bool valid);

    /// @notice The post-quantum key registered for `account`, if any.
    function pqcKeyStatus(address account)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven);
}
