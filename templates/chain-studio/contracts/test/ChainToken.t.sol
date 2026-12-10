// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ChainToken} from "../src/ChainToken.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract ChainTokenTest is Test {
    ChainToken token;
    address owner = makeAddr("owner");
    address alice = makeAddr("alice");

    function setUp() public {
        token = new ChainToken("Demo", "DMO", 1_000e18, 100e18, owner);
    }

    function test_initialSupplyGoesToOwner() public view {
        assertEq(token.balanceOf(owner), 100e18);
        assertEq(token.cap(), 1_000e18);
        assertEq(token.decimals(), 18);
    }

    function test_ownerMintsUpToCap() public {
        vm.prank(owner);
        token.mint(alice, 900e18);
        assertEq(token.totalSupply(), 1_000e18);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(ChainToken.CapExceeded.selector, 1_000e18 + 1, 1_000e18));
        token.mint(alice, 1);
    }

    function test_strangerCannotMint() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        token.mint(alice, 1);
    }

    function test_twoStepOwnership() public {
        vm.prank(owner);
        token.transferOwnership(alice);
        assertEq(token.owner(), owner);
        vm.prank(alice);
        token.acceptOwnership();
        assertEq(token.owner(), alice);
    }

    function test_votesNeedDelegation() public {
        assertEq(token.getVotes(owner), 0);
        vm.prank(owner);
        token.delegate(owner);
        assertEq(token.getVotes(owner), 100e18);
    }

    function testFuzz_burnReducesSupply(uint256 amount) public {
        amount = bound(amount, 0, 100e18);
        vm.prank(owner);
        token.burn(amount);
        assertEq(token.totalSupply(), 100e18 - amount);
    }
}
