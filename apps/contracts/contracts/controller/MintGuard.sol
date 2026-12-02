// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PqcGate} from "../pqc/PqcGate.sol";
import {ApprovalText} from "./ApprovalText.sol";
import {GuardedToken} from "../token/GuardedToken.sol";

/// @title MintGuard
/// @notice Controls a GuardedToken: mints, unfreezes and role changes need ML-DSA-87 approvals from two of
/// three officers, mints and role changes wait `delay`, and mints are capped per period even when approved.
/// @dev Role slots: 0 is the operator, 1 to 3 are the officers. Each officer's key hash is pinned when set, and an
/// approval counts only while its officer still holds the same slot with the same pinned key.
contract MintGuard {
    enum Action {
        None,
        Mint,
        Unfreeze,
        SetRole
    }

    struct Request {
        Action action;
        address to;
        uint256 amount;
        string ref;
        uint8 approvals;
        uint64 createdAt;
        bool executed;
        bool cancelled;
        address requester;
    }

    /// @dev Everything an approval text names; a struct keeps `formatApproval` within the stack limit.
    struct ApprovalFields {
        address controller;
        uint256 chainId;
        address signer;
        uint256 id;
        Action action;
        address to;
        uint256 amount;
        uint256 expiresAt;
        uint256 nonce;
    }

    string public constant APP_VERSION = "mintguard-v2";
    string public constant COSMOS_CHAIN_ID = "qorechain-diana";
    uint8 public constant OPERATOR_SLOT = 0;
    uint8 public constant OFFICER_SLOTS = 3;
    uint256 public constant APPROVALS_NEEDED = 2;
    uint256 public constant MAX_REF_BYTES = 64;
    uint64 public constant REQUEST_LIFETIME = 7 days;

    GuardedToken public immutable token;
    uint64 public immutable delay;
    uint64 public immutable periodLength;
    uint256 public immutable periodCap;

    address[OFFICER_SLOTS + 1] private _role;
    bytes32[OFFICER_SLOTS + 1] private _keyHash;

    uint256 public requestCount;
    mapping(uint256 id => Request) private _requests;
    mapping(uint256 id => mapping(uint8 slot => address)) public approvedBy;
    /// @dev How many times a slot has been (re)assigned. Approvals made under an older value no longer count.
    uint32[OFFICER_SLOTS + 1] private _slotEpoch;
    mapping(uint256 id => mapping(uint8 slot => uint32)) private _approvedEpoch;
    /// @notice How many times an account has been frozen; an unfreeze request answers exactly one of them.
    mapping(address account => uint256) public freezeCount;
    mapping(uint256 period => uint256) public minted;
    mapping(address officer => mapping(uint256 nonce => bool)) public usedNonce;

    event Requested(uint256 indexed id, Action indexed action, address indexed to, uint256 amount, string ref);
    event Approved(uint256 indexed id, address indexed officer);
    event Executed(uint256 indexed id);
    event Cancelled(uint256 indexed id, address indexed by);
    event Frozen(address indexed account);
    event Unfrozen(address indexed account);
    event RoleChanged(uint8 indexed slot, address indexed account);

    error NotOperator();
    error NotOfficer();
    error NotOperatorOrOfficer();
    error AlreadyApproved(uint256 id);
    error NotEnoughApprovals(uint256 id, uint256 have);
    error TooEarly(uint256 readyAt);
    error OverPeriodCap(uint256 left, uint256 resetsAt);
    error AlreadyExecuted(uint256 id);
    error NonceUsed(uint256 nonce);
    error KeyNotProven(address account);
    error UnpinnedKey();
    error UnknownRequest(uint256 id);
    error ZeroAddress();
    error ZeroAmount();
    error RefTooLong();
    error BadSlot(uint8 slot);
    error DuplicateRole(address account);
    error DuplicateKey();
    error NotFrozen(address account);
    error InvalidConfig();
    error Expired(uint256 expiredAt);
    error AlreadyCancelled(uint256 id);
    error NotAllowedToCancel();
    error StaleFreeze(uint256 id);
    error RefNotPlain();

    constructor(
        address[OFFICER_SLOTS] memory officers_,
        address operator_,
        uint64 delay_,
        uint64 periodLength_,
        uint256 periodCap_
    ) {
        if (periodLength_ == 0 || periodCap_ == 0) revert InvalidConfig();
        delay = delay_;
        periodLength = periodLength_;
        periodCap = periodCap_;
        _assign(OPERATOR_SLOT, operator_);
        for (uint8 i = 0; i < OFFICER_SLOTS; ++i) {
            _assign(i + 1, officers_[i]);
        }
        token = new GuardedToken("MintGuard Demo Dollar", "mgUSD");
    }

    modifier onlyOperator() {
        if (msg.sender != _role[OPERATOR_SLOT]) revert NotOperator();
        _;
    }

    /// @notice Operator: asks to mint `amount` (smallest unit) to `to`, citing a reserve report `ref`.
    function requestMint(address to, uint256 amount, string calldata ref) external onlyOperator returns (uint256) {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (bytes(ref).length > MAX_REF_BYTES) revert RefTooLong();
        _requirePlain(bytes(ref));
        if (amount > periodCap) revert OverPeriodCap(capLeft(), periodEnd());
        return _request(Action.Mint, to, amount, ref);
    }

    /// @notice Operator: freezes `account` at once.
    function freeze(address account) external onlyOperator {
        if (account == address(0)) revert ZeroAddress();
        if (!token.frozen(account)) ++freezeCount[account];
        token.setFrozen(account, true);
        emit Frozen(account);
    }

    /// @notice Operator or officer: asks to unfreeze `account`; needs two approvals and no wait. The signed amount
    /// field carries the freeze's number, so the approvals cannot undo a later freeze of the same account.
    function requestUnfreeze(address account) external returns (uint256) {
        if (msg.sender != _role[OPERATOR_SLOT] && _slotOf(msg.sender) == 0) revert NotOperatorOrOfficer();
        if (!token.frozen(account)) revert NotFrozen(account);
        return _request(Action.Unfreeze, account, freezeCount[account], "");
    }

    /// @notice Officer: asks to put `account` in role `slot`; the signed amount field carries the slot.
    function requestRoleChange(uint8 slot, address account) external returns (uint256) {
        if (_slotOf(msg.sender) == 0) revert NotOfficer();
        _checkAssignable(slot, account);
        if (slot != OPERATOR_SLOT) _provenKeyHash(account);
        return _request(Action.SetRole, account, slot, "");
    }

    /// @notice Officer: approves request `id` with an ML-DSA-87 signature over `approvalText(id, msg.sender, nonce)`.
    function approve(uint256 id, uint256 nonce, bytes calldata signature) external {
        Request storage r = _live(id);
        uint8 slot = _slotOf(msg.sender);
        if (slot == 0) revert NotOfficer();
        if (_counts(id, slot)) revert AlreadyApproved(id);
        if (usedNonce[msg.sender][nonce]) revert NonceUsed(nonce);
        bytes32 keyHash = PqcGate.checkApproval(msg.sender, COSMOS_CHAIN_ID, bytes(approvalText(id, msg.sender, nonce)), signature);
        if (keyHash != _keyHash[slot]) revert UnpinnedKey();
        usedNonce[msg.sender][nonce] = true;
        approvedBy[id][slot] = msg.sender;
        _approvedEpoch[id][slot] = _slotEpoch[slot];
        r.approvals |= uint8(1 << slot);
        emit Approved(id, msg.sender);
    }

    /// @notice Operator or officer: withdraws a request that has not run, even one with two approvals. A role
    /// change can be withdrawn only by the officer who asked for it, so one officer cannot block a replacement.
    function cancel(uint256 id) external {
        Request storage r = _live(id);
        if (msg.sender != _role[OPERATOR_SLOT] && _slotOf(msg.sender) == 0) revert NotAllowedToCancel();
        if (r.action == Action.SetRole && msg.sender != r.requester) revert NotAllowedToCancel();
        r.cancelled = true;
        emit Cancelled(id, msg.sender);
    }

    /// @notice Anyone: runs request `id` once two current officers approved it and its wait is over.
    function execute(uint256 id) external {
        Request storage r = _live(id);
        uint256 have = validApprovals(id);
        if (have < APPROVALS_NEEDED) revert NotEnoughApprovals(id, have);
        if (block.timestamp < readyAt(id)) revert TooEarly(readyAt(id));
        r.executed = true;
        if (r.action == Action.Mint) {
            uint256 period = block.timestamp / periodLength;
            if (minted[period] + r.amount > periodCap) revert OverPeriodCap(capLeft(), periodEnd());
            minted[period] += r.amount;
            token.mint(r.to, r.amount);
        } else if (r.action == Action.Unfreeze) {
            if (freezeCount[r.to] != r.amount) revert StaleFreeze(id);
            token.setFrozen(r.to, false);
            emit Unfrozen(r.to);
        } else {
            _assign(uint8(r.amount), r.to);
        }
        emit Executed(id);
    }

    /// @notice When request `id` may run: mints and role changes wait `delay`, unfreezes do not.
    function readyAt(uint256 id) public view returns (uint256) {
        Request storage r = _requests[id];
        return r.action == Action.Unfreeze ? r.createdAt : uint256(r.createdAt) + delay;
    }

    /// @notice From this time on request `id` can no longer be approved or run; it must be asked for again.
    function expiresAt(uint256 id) public view returns (uint256) {
        return readyAt(id) + REQUEST_LIFETIME;
    }

    /// @notice The exact text `signer` signs to approve request `id` with `nonce`.
    function approvalText(uint256 id, address signer, uint256 nonce) public view returns (string memory) {
        Request storage r = _requests[id];
        if (r.action == Action.None) revert UnknownRequest(id);
        return formatApproval(ApprovalFields(address(this), block.chainid, signer, id, r.action, r.to, r.amount, expiresAt(id), nonce));
    }

    /// @notice `mintguard-v2|approve|<chainId>|<controller>|<signer>|<id>|<action>|<to>|<amount>|<expiresAt>|<nonce>`.
    function formatApproval(ApprovalFields memory f) public pure returns (string memory) {
        string[] memory parts = new string[](11);
        parts[0] = APP_VERSION;
        parts[1] = "approve";
        parts[2] = ApprovalText.number(f.chainId);
        parts[3] = ApprovalText.account(f.controller);
        parts[4] = ApprovalText.account(f.signer);
        parts[5] = ApprovalText.number(f.id);
        parts[6] = _actionWord(f.action);
        parts[7] = ApprovalText.account(f.to);
        parts[8] = ApprovalText.number(f.amount);
        parts[9] = ApprovalText.number(f.expiresAt);
        parts[10] = ApprovalText.number(f.nonce);
        return ApprovalText.join(parts);
    }

    /// @notice Approvals on request `id` that count now: from officers who still hold the slot, and the pinned key,
    /// they approved under.
    function validApprovals(uint256 id) public view returns (uint256 count) {
        for (uint8 slot = 1; slot <= OFFICER_SLOTS; ++slot) {
            if (_counts(id, slot)) ++count;
        }
    }

    /// @notice The officers whose approval of request `id` counts now; an empty slot is the zero address.
    function validApprovers(uint256 id) external view returns (address[OFFICER_SLOTS] memory list) {
        for (uint8 slot = 1; slot <= OFFICER_SLOTS; ++slot) {
            if (_counts(id, slot)) list[slot - 1] = _role[slot];
        }
    }

    function getRequest(uint256 id) external view returns (Request memory) {
        return _requests[id];
    }

    function operator() external view returns (address) {
        return _role[OPERATOR_SLOT];
    }

    function officers() external view returns (address[OFFICER_SLOTS] memory list, bytes32[OFFICER_SLOTS] memory keyHashes) {
        for (uint8 i = 0; i < OFFICER_SLOTS; ++i) {
            list[i] = _role[i + 1];
            keyHashes[i] = _keyHash[i + 1];
        }
    }

    /// @notice Tokens (smallest unit) that can still be minted in the current period.
    function capLeft() public view returns (uint256) {
        return periodCap - minted[block.timestamp / periodLength];
    }

    /// @notice When the current period ends and the cap resets (unix seconds).
    function periodEnd() public view returns (uint256) {
        return (block.timestamp / periodLength + 1) * periodLength;
    }

    function _request(Action action, address to, uint256 amount, string memory ref) private returns (uint256 id) {
        id = ++requestCount;
        _requests[id] = Request(action, to, amount, ref, 0, uint64(block.timestamp), false, false, msg.sender);
        emit Requested(id, action, to, amount, ref);
    }

    function _live(uint256 id) private view returns (Request storage r) {
        r = _requests[id];
        if (r.action == Action.None) revert UnknownRequest(id);
        if (r.executed) revert AlreadyExecuted(id);
        if (r.cancelled) revert AlreadyCancelled(id);
        if (block.timestamp >= expiresAt(id)) revert Expired(expiresAt(id));
    }

    /// @dev Whether the approval on `id` from officer slot `slot` still counts: the same holder, and no
    /// reassignment or key re-pin of the slot since.
    function _counts(uint256 id, uint8 slot) private view returns (bool) {
        return approvedBy[id][slot] == _role[slot] && _approvedEpoch[id][slot] == _slotEpoch[slot];
    }

    /// @dev References are plain printable ASCII, so nothing can reorder, hide or fake what officers read.
    function _requirePlain(bytes memory ref) private pure {
        for (uint256 i = 0; i < ref.length; ++i) {
            if (ref[i] < 0x20 || ref[i] > 0x7e) revert RefNotPlain();
        }
    }

    /// @dev Returns the officer slot (1 to 3) of `account`, or 0 if it is not an officer.
    function _slotOf(address account) private view returns (uint8) {
        for (uint8 slot = 1; slot <= OFFICER_SLOTS; ++slot) {
            if (_role[slot] == account) return slot;
        }
        return 0;
    }

    /// @dev Every role holder is a distinct non-zero address; re-assigning a slot its own holder re-pins the key.
    function _checkAssignable(uint8 slot, address account) private view {
        if (slot > OFFICER_SLOTS) revert BadSlot(slot);
        if (account == address(0)) revert ZeroAddress();
        for (uint8 s = 0; s <= OFFICER_SLOTS; ++s) {
            if (s != slot && _role[s] == account) revert DuplicateRole(account);
        }
    }

    function _assign(uint8 slot, address account) private {
        _checkAssignable(slot, account);
        if (slot != OPERATOR_SLOT) {
            bytes32 keyHash = _provenKeyHash(account);
            for (uint8 s = 1; s <= OFFICER_SLOTS; ++s) {
                if (s != slot && _keyHash[s] == keyHash) revert DuplicateKey();
            }
            _keyHash[slot] = keyHash;
        }
        _role[slot] = account;
        ++_slotEpoch[slot];
        emit RoleChanged(slot, account);
    }

    /// @dev `account`'s key hash, read through the fail-closed gate; the key must be a proven ML-DSA-87 key.
    function _provenKeyHash(address account) private view returns (bytes32) {
        (bool registered, uint8 algorithmId, bytes memory pubkey, bool proven) = PqcGate.keyStatus(account);
        if (!registered || algorithmId != PqcGate.ML_DSA_87 || !proven) revert KeyNotProven(account);
        return keccak256(pubkey);
    }

    function _actionWord(Action action) private pure returns (string memory) {
        if (action == Action.Mint) return "mint";
        if (action == Action.Unfreeze) return "unfreeze";
        if (action == Action.SetRole) return "setrole";
        revert UnknownRequest(0);
    }
}
