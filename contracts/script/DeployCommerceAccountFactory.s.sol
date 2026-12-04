// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {CommerceAccountFactory} from "../src/CommerceAccountFactory.sol";
import {CommerceEscrow} from "../src/CommerceEscrow.sol";

contract DeployCommerceAccountFactory is Script {
    function run() external returns (CommerceAccountFactory factory) {
        require(block.chainid == 44005, "Wrong network");
        CommerceEscrow escrow = CommerceEscrow(0x14189945a10B4F41d8ca7eC8780F00A04269CcdD);
        require(address(escrow.token()) == 0x456569838f1d43009A91ebA4263147Afd7233483, "Wrong token");
        require(address(escrow.registry()) == 0x51B1D04EC733A7BcF46CB77f297D603eA39f2bfc, "Wrong registry");
        vm.broadcast(vm.envAddress("DEPLOYER"));
        factory = new CommerceAccountFactory(escrow);
        console2.log("CommerceAccountFactory:", address(factory));
    }
}
