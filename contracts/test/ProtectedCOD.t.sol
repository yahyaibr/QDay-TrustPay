// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CommerceEscrow} from "../src/CommerceEscrow.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {ProtectedCOD} from "../src/ProtectedCOD.sol";
import {MockTUSD8} from "./mocks/MockTUSD8.sol";

abstract contract ProtectedCODFixture is Test {
    MockTUSD8 token;
    ProtectedCOD cod;
    address buyer = vm.addr(1234);
    address seller = makeAddr("seller");
    address courier = makeAddr("courier");
    address arbitrator = makeAddr("arbitrator");
    bytes32 constant EVIDENCE = keccak256("evidence");
    uint256 id;

    function setUp() public virtual {
        token = new MockTUSD8();
        IdentityRegistry registry = new IdentityRegistry(address(this));
        cod = new ProtectedCOD(new CommerceEscrow(address(token), address(registry)));
        vm.prank(buyer);
        registry.register(EVIDENCE, false);
        vm.prank(seller);
        registry.register(EVIDENCE, true);
        vm.prank(courier);
        registry.register(EVIDENCE, false);
        vm.prank(arbitrator);
        registry.register(EVIDENCE, false);
        registry.authorizeRole(courier, registry.COURIER_ROLE());
        registry.authorizeRole(arbitrator, registry.ARBITRATOR_ROLE());
        token.mint(buyer, 150e6);
        token.mint(seller, 150e6);
        vm.startPrank(buyer);
        token.approve(address(cod), 20e6);
        id = cod.reserve(seller, courier, 100e6, 20e6, 10e6, keccak256("terms"));
        vm.stopPrank();
    }

    function accept() internal {
        vm.startPrank(seller);
        token.approve(address(cod), 10e6);
        cod.accept(id);
        vm.stopPrank();
    }

    function cashProof(uint256 order, uint256 expiry) internal view returns (bytes memory) {
        bytes32 digest = cod.deliveryDigest(order, buyer, courier, cod.cashEvidenceDigest(order, EVIDENCE), expiry);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(1234, digest);
        return abi.encodePacked(r, s, v);
    }
}

contract ProtectedCODTest is ProtectedCODFixture {
    function testAttestedCashSettlesAndCannotBePaidTwice() public {
        accept();
        uint256 expiry = block.timestamp + 1 hours;
        bytes memory signature = cashProof(id, expiry);
        vm.prank(courier);
        vm.expectRevert();
        cod.attestCash(id, keccak256("different receipt"), expiry, signature);
        vm.prank(courier);
        cod.attestCash(id, EVIDENCE, expiry, signature);
        vm.prank(buyer);
        cod.confirm(id);
        assertEq(token.balanceOf(seller), 170e6);
        assertEq(token.balanceOf(buyer), 130e6);
        assertEq(cod.totalLocked(), 0);
        vm.prank(buyer);
        vm.expectRevert(ProtectedCOD.InvalidState.selector);
        cod.confirm(id);
    }

    function testMissedDeliveryReturnsBothDeposits() public {
        accept();
        vm.warp(vm.getBlockTimestamp() + 14 days);
        cod.processTimeout(id);
        assertEq(token.balanceOf(buyer), 150e6);
        assertEq(token.balanceOf(seller), 150e6);
        assertEq(token.balanceOf(address(cod)), 0);
    }

    function testRefusalNeedsHumanResolution() public {
        accept();
        vm.prank(seller);
        cod.dispute(id, EVIDENCE);
        vm.prank(seller);
        vm.expectRevert(ProtectedCOD.Unauthorized.selector);
        cod.resolve(id, 15e6);
        vm.prank(arbitrator);
        cod.resolve(id, 15e6);
        assertEq(token.balanceOf(buyer), 145e6);
        assertEq(token.balanceOf(seller), 155e6);
        assertEq(cod.totalLocked(), 0);
    }

    function testDisputeTimeoutReturnsOnlyOriginalContributions() public {
        accept();
        uint256 expiry = block.timestamp + 1 hours;
        bytes memory signature = cashProof(id, expiry);
        vm.prank(courier);
        cod.attestCash(id, EVIDENCE, expiry, signature);
        vm.prank(seller);
        cod.dispute(id, EVIDENCE);
        vm.warp(vm.getBlockTimestamp() + cod.DISPUTE_WINDOW() - 1);
        vm.expectRevert(ProtectedCOD.InvalidState.selector);
        cod.processTimeout(id);
        vm.warp(vm.getBlockTimestamp() + 1);
        vm.expectRevert(ProtectedCOD.InvalidState.selector);
        vm.prank(arbitrator);
        cod.resolve(id, 30e6);
        cod.processTimeout(id);
        assertEq(token.balanceOf(buyer), 150e6);
        assertEq(token.balanceOf(seller), 150e6);
        assertEq(cod.totalLocked(), 0);
        vm.expectRevert(ProtectedCOD.InvalidState.selector);
        cod.processTimeout(id);
    }

    function testFuzz_ArbitratedSplitConservesFunds(uint256 buyerShare) public {
        accept();
        vm.prank(buyer);
        cod.dispute(id, EVIDENCE);
        buyerShare = bound(buyerShare, 0, 30e6);
        vm.prank(arbitrator);
        cod.resolve(id, buyerShare);
        assertEq(token.balanceOf(buyer), 130e6 + buyerShare);
        assertEq(token.balanceOf(seller), 170e6 - buyerShare);
        assertEq(cod.totalLocked(), 0);
        assertEq(token.balanceOf(address(cod)), 0);
    }

    function testFuzz_ProofCannotReplayAcrossOrders(uint64 salt) public {
        accept();
        uint256 expiry = block.timestamp + 1 hours;
        bytes memory signature = cashProof(id, expiry);
        vm.startPrank(buyer);
        token.approve(address(cod), 20e6);
        uint256 other = cod.reserve(seller, courier, 100e6, 20e6, 10e6, keccak256(abi.encode(salt)));
        vm.stopPrank();
        vm.startPrank(seller);
        token.approve(address(cod), 10e6);
        cod.accept(other);
        vm.stopPrank();
        vm.prank(courier);
        vm.expectRevert();
        cod.attestCash(other, EVIDENCE, expiry, signature);
        vm.prank(courier);
        cod.attestCash(id, EVIDENCE, expiry, signature);
        vm.prank(courier);
        vm.expectRevert(ProtectedCOD.InvalidState.selector);
        cod.attestCash(id, EVIDENCE, expiry, signature);
    }
}
