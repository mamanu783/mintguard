// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title GuardedToken
/// @notice ERC-20 whose only minter and freezer is the contract that deployed it.
/// @dev A frozen account can neither send, receive, nor spend an allowance, and nothing can be minted to it.
contract GuardedToken is ERC20 {
    /// @notice The only account allowed to mint, freeze and unfreeze; fixed at deployment.
    address public immutable controller;

    /// @notice Whether an account is frozen.
    mapping(address account => bool) public frozen;

    /// @notice Emitted when an account is frozen or unfrozen.
    event FreezeChanged(address indexed account, bool frozen);

    /// @notice Thrown when a caller other than the controller mints or changes a freeze.
    error NotController();

    /// @notice Thrown when a transfer or mint involves a frozen account.
    error AccountFrozen(address account);

    /// @notice Thrown when asked to freeze the zero address, which every mint comes from.
    error ZeroAddress();

    constructor(string memory name_, string memory symbol_) ERC20(name_, symbol_) {
        controller = msg.sender;
    }

    modifier onlyController() {
        if (msg.sender != controller) revert NotController();
        _;
    }

    /// @notice Mints `amount` (smallest unit) to `to`.
    function mint(address to, uint256 amount) external onlyController {
        _mint(to, amount);
    }

    /// @notice Freezes or unfreezes `account`.
    function setFrozen(address account, bool value) external onlyController {
        if (account == address(0)) revert ZeroAddress();
        frozen[account] = value;
        emit FreezeChanged(account, value);
    }

    /// @dev A frozen account cannot move other people's tokens through an allowance either.
    function _spendAllowance(address owner, address spender, uint256 value) internal override {
        if (frozen[spender]) revert AccountFrozen(spender);
        super._spendAllowance(owner, spender, value);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (frozen[from]) revert AccountFrozen(from);
        if (frozen[to]) revert AccountFrozen(to);
        super._update(from, to, value);
    }
}
