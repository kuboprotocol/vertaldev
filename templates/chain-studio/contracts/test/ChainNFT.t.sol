// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ChainNFT} from "../src/ChainNFT.sol";

contract ChainNFTTest is Test {
    ChainNFT nft;
    address owner = makeAddr("owner");
    address alice = makeAddr("alice");

    function setUp() public {
        nft = new ChainNFT("Demo NFT", "DNFT", "ipfs://base/", owner, owner, 500);
    }

    function test_mintAndUri() public {
        vm.prank(owner);
        uint256 id = nft.safeMint(alice);
        assertEq(id, 1);
        assertEq(nft.ownerOf(1), alice);
        assertEq(nft.tokenURI(1), "ipfs://base/1");
    }

    function test_royalty() public view {
        (address recv, uint256 amount) = nft.royaltyInfo(1, 10_000);
        assertEq(recv, owner);
        assertEq(amount, 500);
    }

    function test_onlyOwnerMints() public {
        vm.prank(alice);
        vm.expectRevert();
        nft.safeMint(alice);
    }
}
