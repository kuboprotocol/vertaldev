// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ChainCollection} from "../src/ChainCollection.sol";

contract ChainCollectionTest is Test {
    ChainCollection items;
    address owner = makeAddr("owner");
    address alice = makeAddr("alice");

    function setUp() public {
        items = new ChainCollection("ipfs://items/{id}.json", owner);
    }

    function test_mintTracksSupply() public {
        vm.prank(owner);
        items.mint(alice, 7, 3, "");
        assertEq(items.balanceOf(alice, 7), 3);
        assertEq(items.totalSupply(7), 3);
    }

    function test_onlyOwnerMints() public {
        vm.prank(alice);
        vm.expectRevert();
        items.mint(alice, 1, 1, "");
    }
}
