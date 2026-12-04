// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {CommerceAccount} from "../src/CommerceAccount.sol";
import {CommerceAccountFactory} from "../src/CommerceAccountFactory.sol";
import {CommerceEscrow} from "../src/CommerceEscrow.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {MockTUSD8} from "./mocks/MockTUSD8.sol";

abstract contract CommerceAccountFixture is Test {
    MockTUSD8 token;
    CommerceEscrow escrow;
    CommerceAccount account;
    CommerceAccountFactory factory;
    address owner = vm.addr(111);
    address key = makeAddr("session");
    address seller = makeAddr("seller");
    address courier = makeAddr("courier");
    bytes32 constant PRODUCT = keccak256("product");
    bytes32 constant LISTING = keccak256("listing");
    uint256 constant PRICE = 50e6;
    uint256 constant GUARANTEE = 1e6;

    function policyFor(uint64 expiry, uint64 maxOrders) internal view returns (CommerceAccount.Policy memory) {
        return CommerceAccount.Policy(
            key,
            seller,
            courier,
            keccak256(abi.encode(LISTING, PRICE, GUARANTEE, PRODUCT)),
            50e6,
            80e6,
            100e6,
            expiry,
            maxOrders
        );
    }

    function setUp() public virtual {
        vm.warp(5 days);
        token = new MockTUSD8();
        IdentityRegistry registry = new IdentityRegistry(address(this));
        escrow = new CommerceEscrow(address(token), address(registry));
        factory = new CommerceAccountFactory(escrow);
        vm.startPrank(owner);
        account = factory.createAccount();
        assertEq(address(factory.createAccount()), address(account));
        account.registerBuyer(PRODUCT);
        account.authorize(policyFor(uint64(block.timestamp + 10 days), 8));
        vm.stopPrank();
        vm.prank(seller);
        registry.register(PRODUCT, true);
        vm.prank(courier);
        registry.register(PRODUCT, false);
        registry.authorizeRole(courier, registry.COURIER_ROLE());
        token.mint(address(account), 1000e6);
        token.mint(seller, 100e6);
        vm.prank(seller);
        token.approve(address(escrow), 100e6);
    }

    function buy(uint256 nonce, uint256 cost) internal returns (uint256) {
        vm.prank(key);
        return account.purchase(1, bytes32(nonce), seller, courier, cost, GUARANTEE, LISTING, PRODUCT);
    }
}

contract CommerceAccountTest is CommerceAccountFixture {
    function testPurchaseAndTimeout() public {
        uint256 id = buy(1, 50e6);
        assertEq(account.purchaseOrders(bytes32(uint256(1))), id);
        assertEq(escrow.getOrder(id).buyer, address(account));
        assertEq(account.spent(), 50e6);
        assertEq(token.allowance(address(account), address(escrow)), 0);
        vm.warp(escrow.getOrder(id).deadline);
        escrow.processTimeout(id);
        assertEq(token.balanceOf(address(account)), 1000e6);
        assertEq(account.spent(), 50e6);
    }

    function testDailyAndCumulativeLimits() public {
        buy(1, 50e6);
        vm.expectRevert(CommerceAccount.SpendingLimit.selector);
        buy(2, PRICE);
        vm.warp(vm.getBlockTimestamp() + 1 days);
        buy(2, PRICE);
        vm.warp(vm.getBlockTimestamp() + 1 days);
        vm.expectRevert(CommerceAccount.SpendingLimit.selector);
        buy(3, PRICE);
        assertEq(account.spent(), 100e6);
    }

    function testFuzz_OverTransactionCap(uint256 cost) public {
        cost = bound(cost, 50e6 + 1, type(uint256).max);
        vm.expectRevert(CommerceAccount.SpendingLimit.selector);
        buy(1, cost);
    }

    function testReplay() public {
        buy(1, PRICE);
        vm.expectRevert(CommerceAccount.PurchaseAlreadyExecuted.selector);
        buy(1, PRICE);
    }

    function testWrongSeller() public {
        vm.expectRevert(CommerceAccount.ScopeMismatch.selector);
        vm.prank(key);
        account.purchase(1, PRODUCT, owner, courier, PRICE, GUARANTEE, LISTING, PRODUCT);
    }

    function testExpired() public {
        vm.warp(vm.getBlockTimestamp() + 10 days);
        vm.expectRevert(CommerceAccount.Unauthorized.selector);
        buy(1, PRICE);
    }

    function testRevoked() public {
        vm.prank(owner);
        account.revoke();
        vm.expectRevert(CommerceAccount.Unauthorized.selector);
        buy(1, PRICE);
    }

    function testEmergencySwitchRequiresNewPolicy() public {
        vm.startPrank(owner);
        account.setEmergencyDisabled(true);
        account.setEmergencyDisabled(false);
        vm.stopPrank();
        vm.expectRevert(CommerceAccount.Unauthorized.selector);
        buy(1, PRICE);
    }

    function testSessionCannotWithdrawOrApprove() public {
        vm.prank(key);
        vm.expectRevert(CommerceAccount.Unauthorized.selector);
        account.withdraw(1);
        vm.prank(key);
        (bool success,) = address(account).call(abi.encodeCall(token.approve, (key, 1)));
        assertFalse(success);
    }

    function testFuzz_SubstitutedTermsRevert(uint128 cost, uint256 guarantee, bytes32 listing, bytes32 digest) public {
        cost = uint128(bound(cost, 1, PRICE));
        vm.assume(cost != PRICE || guarantee != GUARANTEE || listing != LISTING || digest != PRODUCT);
        vm.expectRevert(CommerceAccount.ScopeMismatch.selector);
        vm.prank(key);
        account.purchase(1, PRODUCT, seller, courier, cost, guarantee, listing, digest);
        assertEq(account.spent(), 0);
        assertEq(account.ordersUsed(), 0);
        assertEq(account.purchaseOrders(PRODUCT), 0);
        assertEq(token.allowance(address(account), address(escrow)), 0);
    }

    function testEachPurchaseTermIsBoundIndependently() public {
        vm.startPrank(key);
        vm.expectRevert(CommerceAccount.ScopeMismatch.selector);
        account.purchase(1, PRODUCT, seller, courier, PRICE - 1, GUARANTEE, LISTING, PRODUCT);
        vm.expectRevert(CommerceAccount.ScopeMismatch.selector);
        account.purchase(1, PRODUCT, seller, courier, PRICE, GUARANTEE + 1, LISTING, PRODUCT);
        vm.expectRevert(CommerceAccount.ScopeMismatch.selector);
        account.purchase(1, PRODUCT, seller, courier, PRICE, GUARANTEE, bytes32(uint256(1)), PRODUCT);
        vm.expectRevert(CommerceAccount.ScopeMismatch.selector);
        account.purchase(1, PRODUCT, seller, courier, PRICE, GUARANTEE, LISTING, bytes32(uint256(1)));
        vm.stopPrank();
        buy(1, PRICE);
    }

    function testReplacementInvalidatesOldPolicyAndRetainsReplayProtection() public {
        buy(1, PRICE);
        vm.prank(owner);
        account.authorize(policyFor(uint64(block.timestamp + 1 days), 1));
        vm.expectRevert(CommerceAccount.Unauthorized.selector);
        buy(2, PRICE);
        vm.expectRevert(CommerceAccount.PurchaseAlreadyExecuted.selector);
        vm.prank(key);
        account.purchase(2, bytes32(uint256(1)), seller, courier, PRICE, GUARANTEE, LISTING, PRODUCT);
        vm.prank(key);
        account.purchase(2, bytes32(uint256(2)), seller, courier, PRICE, GUARANTEE, LISTING, PRODUCT);
        vm.expectRevert(CommerceAccount.SpendingLimit.selector);
        vm.prank(key);
        account.purchase(2, bytes32(uint256(3)), seller, courier, PRICE, GUARANTEE, LISTING, PRODUCT);
    }

    function testEscrowRevertRollsBackSpendAllowanceAndReplayState() public {
        vm.prank(owner);
        account.withdraw(1000e6);
        vm.expectRevert();
        buy(1, PRICE);
        assertEq(account.spent(), 0);
        assertEq(account.ordersUsed(), 0);
        assertEq(account.purchaseOrders(bytes32(uint256(1))), 0);
        assertEq(token.allowance(address(account), address(escrow)), 0);
        token.mint(address(account), PRICE);
        buy(1, PRICE);
    }

    function test1271RequiresOwnerAndAccountDomain() public {
        CommerceAccount other = new CommerceAccount(owner, escrow);
        bytes32 digest = PRODUCT;
        bytes32 signedDigest = MessageHashUtils.toEthSignedMessageHash(account.deliveryOwnerDigest(digest));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(111, signedDigest);
        bytes memory signature = abi.encodePacked(r, s, v);
        assertEq(account.isValidSignature(digest, signature), bytes4(0x1626ba7e));
        assertEq(other.isValidSignature(digest, signature), bytes4(0xffffffff));
        (, uint256 sessionPrivateKey) = makeAddrAndKey("session");
        (v, r, s) = vm.sign(sessionPrivateKey, signedDigest);
        assertEq(account.isValidSignature(digest, abi.encodePacked(r, s, v)), bytes4(0xffffffff));
        assertEq(account.isValidSignature(digest, hex"1234"), bytes4(0xffffffff));
    }

    function testContractBuyerDeliverySettlement() public {
        uint256 id = buy(1, 50e6);
        vm.startPrank(seller);
        escrow.acceptOrder(id);
        escrow.markShipped(id, PRODUCT);
        vm.stopPrank();
        uint256 expiry = block.timestamp + 1 hours;
        bytes32 digest = escrow.deliveryDigest(id, address(account), courier, PRODUCT, expiry);
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(111, MessageHashUtils.toEthSignedMessageHash(account.deliveryOwnerDigest(digest)));
        vm.prank(courier);
        escrow.confirmDelivery(id, PRODUCT, expiry, abi.encodePacked(r, s, v));
        vm.prank(owner);
        account.acceptDelivery(id);
        assertEq(uint256(escrow.getOrder(id).status), uint256(CommerceEscrow.Status.Completed));
        assertEq(token.balanceOf(seller), 150e6);
    }
}
