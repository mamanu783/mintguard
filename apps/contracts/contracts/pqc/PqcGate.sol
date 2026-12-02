// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IQoreChainPqc} from "./IQoreChainPqc.sol";

/// @title PqcGate
/// @notice MintGuard's only way to reach QoreChain's post-quantum precompiles. Every call fails closed: a
/// reverting precompile, an empty answer (the precompile is not active on this network) or an answer that does
/// not decode all revert, so no check can pass because a precompile is missing.
library PqcGate {
    address internal constant VERIFY = 0x0000000000000000000000000000000000000a01;
    address internal constant KEY_STATUS = 0x0000000000000000000000000000000000000a02;

    uint8 internal constant ML_DSA_87 = 1;
    uint256 internal constant SIGNATURE_BYTES = 4627;

    /// @dev The prefix QoreChain reserves for its own signing domains; an approval text never starts with it.
    bytes10 private constant RESERVED = "qorechain-";
    /// @dev What QoreX signs: this, the Cosmos chain id, a pipe, then the text.
    bytes private constant DOMAIN = "qorechain-msg-v1|";

    error PrecompileUnavailable(address precompile);
    error PrecompileFailed(address precompile);
    error WrongSignatureLength(uint256 length);
    error ReservedText();
    error NoKeyRegistered();
    error WrongKeyAlgorithm(uint8 algorithmId);
    error KeyPossessionUnproven();
    error SignatureRejected();

    /// @notice What the chain says about `account`'s post-quantum key, read without trusting an empty answer.
    function keyStatus(address account)
        internal
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven)
    {
        (bool ok, bytes memory data) = KEY_STATUS.staticcall(abi.encodeCall(IQoreChainPqc.pqcKeyStatus, (account)));
        if (!ok) revert PrecompileFailed(KEY_STATUS);
        if (data.length == 0) revert PrecompileUnavailable(KEY_STATUS);
        (registered, algorithmId, pubkey, possessionProven) = abi.decode(data, (bool, uint8, bytes, bool));
    }

    /// @notice `account`'s registered key, which must be ML-DSA-87 with its proof of possession accepted.
    function provenKey(address account) internal view returns (bytes memory pubkey) {
        (bool registered, uint8 algorithmId, bytes memory key, bool proven) = keyStatus(account);
        if (!registered) revert NoKeyRegistered();
        if (algorithmId != ML_DSA_87) revert WrongKeyAlgorithm(algorithmId);
        if (!proven) revert KeyPossessionUnproven();
        return key;
    }

    /// @notice Checks `signature`, made by `signer`'s proven key in QoreX over `text` for `cosmosChainId`, and
    /// returns the `keccak256` of that key so the caller can compare it with the key it pinned.
    function checkApproval(address signer, string memory cosmosChainId, bytes memory text, bytes memory signature)
        internal
        view
        returns (bytes32 keyHash)
    {
        if (signature.length != SIGNATURE_BYTES) revert WrongSignatureLength(signature.length);
        if (_startsReserved(text)) revert ReservedText();
        bytes memory pubkey = provenKey(signer);
        bytes memory message = bytes.concat(DOMAIN, bytes(cosmosChainId), "|", text);
        (bool ok, bytes memory data) =
            VERIFY.staticcall(abi.encodeCall(IQoreChainPqc.pqcVerify, (pubkey, signature, message)));
        if (!ok) revert PrecompileFailed(VERIFY);
        if (data.length == 0) revert PrecompileUnavailable(VERIFY);
        if (!abi.decode(data, (bool))) revert SignatureRejected();
        return keccak256(pubkey);
    }

    function _startsReserved(bytes memory text) private pure returns (bool) {
        if (text.length < 10) return false;
        bytes10 head;
        assembly ("memory-safe") {
            head := mload(add(text, 0x20))
        }
        return head == RESERVED;
    }
}
