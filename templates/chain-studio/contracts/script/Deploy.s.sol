// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {ChainToken} from "../src/ChainToken.sol";
import {ChainNFT} from "../src/ChainNFT.sol";
import {ChainCollection} from "../src/ChainCollection.sol";
import {ChainVault} from "../src/ChainVault.sol";
import {ChainTimelock} from "../src/ChainTimelock.sol";
import {ChainGovernor} from "../src/ChainGovernor.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";

/// @notice Deploys the chain's contracts with YOUR wallet. Nobody else signs.
///   forge script script/Deploy.s.sol --rpc-url $RPC_URL --account <your-keystore> --broadcast
///   (create the keystore once with: cast wallet import <name> --interactive; or use --ledger)
/// Values come from contracts.config.json. Public mainnets are refused on purpose: audit first.
contract Deploy is Script {
    error MainnetRefused(uint256 chainId);

    function _refuseMainnets() internal view {
        uint256[17] memory mainnets = [
            uint256(1), 10, 56, 100, 137, 250, 324, 1101, 5000, 8453, 42161, 42170, 43114, 59144, 81457, 534352, 7777777
        ];
        for (uint256 i = 0; i < mainnets.length; i++) {
            if (block.chainid == mainnets[i]) revert MainnetRefused(block.chainid);
        }
    }

    function run() external {
        _refuseMainnets();
        string memory cfg = vm.readFile("contracts.config.json");
        vm.startBroadcast();
        ChainToken token = _token(cfg);
        if (vm.parseJsonBool(cfg, ".nft.enabled")) _nft(cfg);
        if (vm.parseJsonBool(cfg, ".collection.enabled")) _collection(cfg);
        if (vm.parseJsonBool(cfg, ".vault.enabled")) _vault(cfg, token);
        if (vm.parseJsonBool(cfg, ".governor.enabled")) _governance(cfg, token);
        vm.stopBroadcast();
    }

    function _token(string memory cfg) internal returns (ChainToken token) {
        token = new ChainToken(
            vm.parseJsonString(cfg, ".token.name"),
            vm.parseJsonString(cfg, ".token.symbol"),
            vm.parseJsonUint(cfg, ".token.capWei"),
            vm.parseJsonUint(cfg, ".token.initialSupplyWei"),
            msg.sender
        );
        console2.log("ChainToken", address(token));
    }

    function _nft(string memory cfg) internal {
        ChainNFT nft = new ChainNFT(
            vm.parseJsonString(cfg, ".nft.name"),
            vm.parseJsonString(cfg, ".nft.symbol"),
            vm.parseJsonString(cfg, ".nft.baseURI"),
            msg.sender,
            msg.sender,
            uint96(vm.parseJsonUint(cfg, ".nft.royaltyBps"))
        );
        console2.log("ChainNFT", address(nft));
    }

    function _collection(string memory cfg) internal {
        ChainCollection items = new ChainCollection(vm.parseJsonString(cfg, ".collection.uri"), msg.sender);
        console2.log("ChainCollection", address(items));
    }

    function _vault(string memory cfg, ChainToken token) internal {
        ChainVault vault =
            new ChainVault(token, vm.parseJsonString(cfg, ".vault.name"), vm.parseJsonString(cfg, ".vault.symbol"));
        console2.log("ChainVault", address(vault));
    }

    function _governance(string memory cfg, ChainToken token) internal {
        address[] memory none = new address[](0);
        ChainTimelock timelock =
            new ChainTimelock(vm.parseJsonUint(cfg, ".governor.timelockDelaySeconds"), none, none, msg.sender);
        ChainGovernor governor = new ChainGovernor(
            vm.parseJsonString(cfg, ".governor.name"),
            token,
            TimelockController(payable(address(timelock))),
            uint48(vm.parseJsonUint(cfg, ".governor.votingDelayBlocks")),
            uint32(vm.parseJsonUint(cfg, ".governor.votingPeriodBlocks")),
            vm.parseJsonUint(cfg, ".governor.quorumPercent")
        );
        timelock.grantRole(timelock.PROPOSER_ROLE(), address(governor));
        timelock.grantRole(timelock.CANCELLER_ROLE(), address(governor));
        timelock.grantRole(timelock.EXECUTOR_ROLE(), address(0));
        timelock.renounceRole(timelock.DEFAULT_ADMIN_ROLE(), msg.sender);
        console2.log("ChainTimelock", address(timelock));
        console2.log("ChainGovernor", address(governor));
    }
}
