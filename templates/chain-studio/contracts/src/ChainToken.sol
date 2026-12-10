// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {ERC20Votes} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Votes.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Nonces} from "@openzeppelin/contracts/utils/Nonces.sol";

/// @title ChainToken
/// @notice ERC-20 with a hard cap, EIP-2612 permit, on-chain votes (for the Governor) and burn.
/// @dev Ownership moves in two steps (transferOwnership + acceptOwnership), so a multisig (e.g. a Safe)
///      can be the owner without the risk of a typo locking the token.
contract ChainToken is ERC20, ERC20Burnable, ERC20Permit, ERC20Votes, Ownable2Step {
    /// @notice Maximum supply, in the smallest unit (18 decimals).
    uint256 public immutable cap;

    error CapExceeded(uint256 requested, uint256 cap);
    error ZeroCap();

    constructor(string memory name_, string memory symbol_, uint256 cap_, uint256 initialSupply, address initialOwner)
        ERC20(name_, symbol_)
        ERC20Permit(name_)
        Ownable(initialOwner)
    {
        if (cap_ == 0) revert ZeroCap();
        cap = cap_;
        if (initialSupply > 0) _mint(initialOwner, initialSupply);
    }

    /// @notice Owner mints new tokens, never above the cap.
    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override(ERC20, ERC20Votes) {
        super._update(from, to, value);
        if (from == address(0) && totalSupply() > cap) revert CapExceeded(totalSupply(), cap);
    }

    function nonces(address owner) public view override(ERC20Permit, Nonces) returns (uint256) {
        return super.nonces(owner);
    }
}
