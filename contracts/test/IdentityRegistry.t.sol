// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/IdentityRegistry.sol";

contract IdentityRegistryTest is Test {
    IdentityRegistry registry;

    address admin = makeAddr("admin");
    address buyer = makeAddr("buyer");
    address seller = makeAddr("seller");
    address courier = makeAddr("courier");
    address attacker = makeAddr("attacker");

    bytes32 constant META = keccak256("User profile");

    function setUp() public {
        registry = new IdentityRegistry(admin);
    }

    function registerUser(address user, bool asSeller) internal {
        vm.prank(user);
        registry.register(META, asSeller);
    }

    function test_RegisterBuyer() public {
        registerUser(buyer, false);

        assertTrue(registry.isAuthorized(buyer, registry.BUYER_ROLE()));

        assertFalse(registry.isAuthorized(buyer, registry.SELLER_ROLE()));

        assertEq(registry.totalUsers(), 1);
    }

    function test_RegisterSeller() public {
        registerUser(seller, true);

        assertTrue(registry.isAuthorized(seller, registry.SELLER_ROLE()));
    }

    function test_RevertDuplicateRegistration() public {
        registerUser(buyer, false);

        vm.prank(buyer);
        vm.expectRevert(IdentityRegistry.AlreadyRegistered.selector);
        registry.register(META, false);
    }

    function test_RevertEmptyMetadata() public {
        vm.prank(buyer);
        vm.expectRevert(IdentityRegistry.InvalidMetadata.selector);
        registry.register(bytes32(0), false);
    }

    function test_EnableSeller() public {
        registerUser(buyer, false);

        vm.prank(buyer);
        registry.enableSeller();

        assertTrue(registry.isAuthorized(buyer, registry.SELLER_ROLE()));
    }

    function test_AuthorizeCourier() public {
        registerUser(courier, false);

        bytes32 role = registry.COURIER_ROLE();

        vm.prank(admin);
        registry.authorizeRole(courier, role);

        assertTrue(registry.isAuthorized(courier, role));
    }

    function test_RevertPrivilegeEscalation() public {
        registerUser(attacker, false);

        bytes32 role = registry.ARBITRATOR_ROLE();

        vm.prank(attacker);
        vm.expectRevert();
        registry.authorizeRole(attacker, role);

        assertFalse(registry.isAuthorized(attacker, role));
    }

    function test_RevertDirectRoleGrant() public {
        registerUser(attacker, false);

        bytes32 role = registry.ARBITRATOR_ROLE();

        vm.prank(attacker);
        vm.expectRevert();
        registry.grantRole(role, attacker);

        assertFalse(registry.hasRole(role, attacker));
    }

    function test_SuspendUser() public {
        registerUser(buyer, false);

        vm.prank(admin);
        registry.setUserStatus(buyer, false);

        assertFalse(registry.isAuthorized(buyer, registry.BUYER_ROLE()));
    }

    function test_RevertUnauthorizedSuspension() public {
        registerUser(buyer, false);

        vm.prank(attacker);
        vm.expectRevert();
        registry.setUserStatus(buyer, false);
    }

    function test_ReactivateUser() public {
        registerUser(buyer, false);

        vm.startPrank(admin);
        registry.setUserStatus(buyer, false);
        registry.setUserStatus(buyer, true);
        vm.stopPrank();

        assertTrue(registry.isAuthorized(buyer, registry.BUYER_ROLE()));
    }

    function test_UpdateMetadata() public {
        registerUser(buyer, false);

        bytes32 newMeta = keccak256("Updated profile");

        vm.prank(buyer);
        registry.updateMetadata(newMeta);

        (bytes32 stored,,) = registry.profiles(buyer);

        assertEq(stored, newMeta);
    }

    function test_RevertUnregisteredSeller() public {
        vm.prank(attacker);
        vm.expectRevert(IdentityRegistry.InvalidStatus.selector);
        registry.enableSeller();
    }

    function test_RevertSuspendedSeller() public {
        registerUser(buyer, false);

        vm.prank(admin);
        registry.setUserStatus(buyer, false);

        vm.prank(buyer);
        vm.expectRevert(IdentityRegistry.InvalidStatus.selector);
        registry.enableSeller();
    }

    function test_NoCourierPrivilegeResurrection() public {
        registerUser(courier, false);
        bytes32 role = registry.COURIER_ROLE();

        vm.startPrank(admin);
        registry.authorizeRole(courier, role);
        registry.setUserStatus(courier, false);
        registry.setUserStatus(courier, true);
        vm.stopPrank();

        assertFalse(registry.hasRole(role, courier));
        assertFalse(registry.isAuthorized(courier, role));
    }

    function test_NoArbitratorPrivilegeResurrection() public {
        registerUser(attacker, false);
        bytes32 role = registry.ARBITRATOR_ROLE();

        vm.startPrank(admin);
        registry.authorizeRole(attacker, role);
        registry.setUserStatus(attacker, false);
        registry.setUserStatus(attacker, true);
        vm.stopPrank();

        assertFalse(registry.hasRole(role, attacker));
        assertFalse(registry.isAuthorized(attacker, role));
    }
}
