// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "forge-std/console2.sol";

import "../src/IdentityRegistry.sol";
import "../src/CommerceEscrow.sol";

contract DeployTrustPay is Script {
    function run() external {
        require(block.chainid == 44005, "Wrong network");

        address admin = vm.envAddress("DEPLOYER");
        address token = vm.envAddress("TUSD8");

        require(token.code.length > 0, "Invalid token");

        vm.startBroadcast(admin);

        IdentityRegistry registry = new IdentityRegistry(admin);

        CommerceEscrow escrow = new CommerceEscrow(token, address(registry));

        vm.stopBroadcast();

        console2.log("IdentityRegistry:", address(registry));
        console2.log("CommerceEscrow:", address(escrow));
        console2.log("tUSD8:", token);
        console2.log("Admin:", admin);
    }
}
