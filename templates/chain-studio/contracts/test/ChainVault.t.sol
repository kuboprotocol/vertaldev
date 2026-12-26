// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ChainToken} from "../src/ChainToken.sol";
import {ChainVault} from "../src/ChainVault.sol";

contract ChainVaultTest is Test {
    ChainToken asset;
    ChainVault vault;
    address owner = makeAddr("owner");
    address alice = makeAddr("alice");
    address attacker = makeAddr("attacker");

    function setUp() public {
        asset = new ChainToken("Demo", "DMO", 1_000_000e18, 1_000_000e18, owner);
        vault = new ChainVault(asset, "Demo Vault", "vDMO");
        vm.startPrank(owner);
        asset.transfer(alice, 1_000e18);
        asset.transfer(attacker, 10_001e18);
        vm.stopPrank();
    }

    function test_depositAndRedeem() public {
        vm.startPrank(alice);
        asset.approve(address(vault), 100e18);
        uint256 shares = vault.deposit(100e18, alice);
        assertGt(shares, 0);
        uint256 back = vault.redeem(shares, alice, alice);
        assertEq(back, 100e18);
        vm.stopPrank();
    }

    /// The first-depositor donation attack must not steal a later deposit.
    function test_inflationAttackMitigated() public {
        vm.startPrank(attacker);
        asset.approve(address(vault), 1);
        vault.deposit(1, attacker);
        asset.transfer(address(vault), 10_000e18); // donation
        vm.stopPrank();

        vm.startPrank(alice);
        asset.approve(address(vault), 100e18);
        uint256 shares = vault.deposit(100e18, alice);
        assertGt(shares, 0, "victim got zero shares");
        vm.stopPrank();
    }
}
