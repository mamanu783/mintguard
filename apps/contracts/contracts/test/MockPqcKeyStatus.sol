// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Test double for the key-lookup precompile: tests install its code at `0x…0a02` and set what each
/// account's registered key looks like. `setBroken` makes every lookup revert.
contract MockPqcKeyStatus {
    struct Entry {
        bool registered;
        uint8 algorithmId;
        bytes pubkey;
        bool possessionProven;
    }

    mapping(address => Entry) private _entries;
    bool private _broken;

    function set(address who, bool registered, uint8 algorithmId, bytes calldata pubkey, bool possessionProven) external {
        _entries[who] = Entry(registered, algorithmId, pubkey, possessionProven);
    }

    function setBroken(bool value) external {
        _broken = value;
    }

    function pqcKeyStatus(address who)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven)
    {
        require(!_broken, "key status is broken");
        Entry storage e = _entries[who];
        return (e.registered, e.algorithmId, e.pubkey, e.possessionProven);
    }
}
