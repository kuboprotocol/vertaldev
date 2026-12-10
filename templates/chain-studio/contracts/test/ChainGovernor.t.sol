// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ChainToken} from "../src/ChainToken.sol";
import {ChainTimelock} from "../src/ChainTimelock.sol";
import {ChainGovernor} from "../src/ChainGovernor.sol";
import {IGovernor} from "@openzeppelin/contracts/governance/IGovernor.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";

contract ChainGovernorTest is Test {
    ChainToken token;
    ChainTimelock timelock;
    ChainGovernor governor;
    address voter = makeAddr("voter");
    address receiver = makeAddr("receiver");

    function setUp() public {
        token = new ChainToken("Demo", "DMO", 1_000_000e18, 1_000_000e18, voter);
        address[] memory none = new address[](0);
        timelock = new ChainTimelock(1 days, none, none, address(this));
        governor = new ChainGovernor("Demo Governor", token, TimelockController(payable(address(timelock))), 1, 50, 4);
        timelock.grantRole(timelock.PROPOSER_ROLE(), address(governor));
        timelock.grantRole(timelock.CANCELLER_ROLE(), address(governor));
        timelock.grantRole(timelock.EXECUTOR_ROLE(), address(0)); // anyone executes after the delay
        timelock.renounceRole(timelock.DEFAULT_ADMIN_ROLE(), address(this));

        vm.prank(voter);
        token.delegate(voter);
        vm.prank(voter);
        token.transfer(address(timelock), 1_000e18); // treasury
        vm.roll(block.number + 1);
    }

    function test_fullProposalLifecycle() public {
        address[] memory targets = new address[](1);
        uint256[] memory values = new uint256[](1);
        bytes[] memory calldatas = new bytes[](1);
        targets[0] = address(token);
        calldatas[0] = abi.encodeCall(token.transfer, (receiver, 10e18));
        string memory description = "Grant 10 tokens";

        vm.prank(voter);
        uint256 id = governor.propose(targets, values, calldatas, description);
        vm.roll(block.number + governor.votingDelay() + 1);
        vm.prank(voter);
        governor.castVote(id, 1);
        vm.roll(block.number + governor.votingPeriod() + 1);
        assertEq(uint256(governor.state(id)), uint256(IGovernor.ProposalState.Succeeded));

        bytes32 h = keccak256(bytes(description));
        governor.queue(targets, values, calldatas, h);
        vm.warp(block.timestamp + 1 days + 1);
        governor.execute(targets, values, calldatas, h);
        assertEq(token.balanceOf(receiver), 10e18);
    }

    function test_timelockAdminRenounced() public view {
        assertFalse(timelock.hasRole(timelock.DEFAULT_ADMIN_ROLE(), address(this)));
    }
}
