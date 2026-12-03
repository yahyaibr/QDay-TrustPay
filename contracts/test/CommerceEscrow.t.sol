// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/IdentityRegistry.sol";
import "../src/CommerceEscrow.sol";
import "./mocks/MockTUSD8.sol";

contract CommerceEscrowTest is Test {
    IdentityRegistry registry;
    CommerceEscrow escrow;
    MockTUSD8 token;

    address admin = makeAddr("admin");
    uint256 constant BUYER_PK = 0xA11CE;
    address buyer = vm.addr(BUYER_PK);
    address seller = makeAddr("seller");
    address courier = makeAddr("courier");
    address arbitrator = makeAddr("arbitrator");
    address attacker = makeAddr("attacker");

    uint256 constant PRICE = 100e6;
    uint256 constant GUARANTEE = 10e6;
    uint256 constant INITIAL = 1000e6;

    bytes32 constant META = keccak256("profile");
    bytes32 constant PRODUCT = keccak256("product");
    bytes32 constant SHIPPING = keccak256("shipping");
    bytes32 constant DELIVERY = keccak256("delivery");
    bytes32 constant EVIDENCE = keccak256("evidence");

    function setUp() public {
        registry = new IdentityRegistry(admin);
        token = new MockTUSD8();

        escrow = new CommerceEscrow(address(token), address(registry));

        register(buyer, false);
        register(seller, true);
        register(courier, false);
        register(arbitrator, false);
        register(attacker, false);

        bytes32 courierRole = registry.COURIER_ROLE();
        bytes32 arbitratorRole = registry.ARBITRATOR_ROLE();

        vm.startPrank(admin);
        registry.authorizeRole(courier, courierRole);
        registry.authorizeRole(arbitrator, arbitratorRole);
        vm.stopPrank();

        token.mint(buyer, INITIAL);
        token.mint(seller, INITIAL);
        token.mint(attacker, INITIAL);

        vm.prank(buyer);
        token.approve(address(escrow), type(uint256).max);

        vm.prank(seller);
        token.approve(address(escrow), type(uint256).max);
    }

    function register(address user, bool asSeller) internal {
        vm.prank(user);
        registry.register(META, asSeller);
    }

    function create() internal returns (uint256 id) {
        vm.prank(buyer);
        id = escrow.createOrder(seller, courier, PRICE, GUARANTEE, PRODUCT);
    }

    function accepted() internal returns (uint256 id) {
        id = create();

        vm.prank(seller);
        escrow.acceptOrder(id);
    }

    function shipped() internal returns (uint256 id) {
        id = accepted();

        vm.prank(seller);
        escrow.markShipped(id, SHIPPING);
    }

    function delivered() internal returns (uint256 id) {
        id = shipped();

        (uint256 expiry, bytes memory signature) = signDelivery(id, DELIVERY);
        vm.prank(courier);
        escrow.confirmDelivery(id, DELIVERY, expiry, signature);
    }

    function disputed() internal returns (uint256 id) {
        id = delivered();

        vm.prank(buyer);
        escrow.openDispute(id, EVIDENCE);
    }

    function assertStatus(uint256 id, CommerceEscrow.Status expected) internal view {
        assertEq(uint256(escrow.getOrder(id).status), uint256(expected));
    }

    // =====================================
    // NORMAL PAYMENT FLOW
    // =====================================

    function test_CreateOrder() public {
        uint256 id = create();

        assertStatus(id, CommerceEscrow.Status.Created);
        assertEq(escrow.totalLocked(), PRICE);
        assertEq(token.balanceOf(buyer), INITIAL - PRICE);
        assertTrue(escrow.isSolvent());
    }

    function test_DualCollateral() public {
        uint256 id = accepted();

        assertStatus(id, CommerceEscrow.Status.Accepted);

        assertEq(escrow.totalLocked(), PRICE + GUARANTEE);

        assertEq(token.balanceOf(seller), INITIAL - GUARANTEE);
    }

    function test_CompletePayment() public {
        uint256 id = delivered();

        vm.prank(buyer);
        escrow.acceptDelivery(id);

        assertStatus(id, CommerceEscrow.Status.Completed);

        assertEq(token.balanceOf(buyer), INITIAL - PRICE);
        assertEq(token.balanceOf(seller), INITIAL + PRICE);
        assertEq(escrow.totalLocked(), 0);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    // =====================================
    // AUTHORIZATION TESTS
    // =====================================

    function test_RevertUnauthorizedAcceptance() public {
        uint256 id = create();

        vm.prank(attacker);
        vm.expectRevert(CommerceEscrow.Unauthorized.selector);
        escrow.acceptOrder(id);
    }

    function test_RevertUnauthorizedShipping() public {
        uint256 id = accepted();

        vm.prank(attacker);
        vm.expectRevert(CommerceEscrow.Unauthorized.selector);
        escrow.markShipped(id, SHIPPING);
    }

    function test_RevertFakeDelivery() public {
        uint256 id = shipped();

        (uint256 expiry, bytes memory signature) = signDelivery(id, DELIVERY);
        vm.prank(attacker);
        vm.expectRevert(CommerceEscrow.Unauthorized.selector);
        escrow.confirmDelivery(id, DELIVERY, expiry, signature);
    }

    function test_RevertSellerConfirmingDelivery() public {
        uint256 id = shipped();

        (uint256 expiry, bytes memory signature) = signDelivery(id, DELIVERY);
        vm.prank(seller);
        vm.expectRevert(CommerceEscrow.Unauthorized.selector);
        escrow.confirmDelivery(id, DELIVERY, expiry, signature);
    }

    function test_RevertUnauthorizedSettlement() public {
        uint256 id = delivered();

        vm.prank(attacker);
        vm.expectRevert(CommerceEscrow.Unauthorized.selector);
        escrow.acceptDelivery(id);
    }

    function test_RevertUnauthorizedDisputeResolution() public {
        uint256 id = disputed();

        vm.prank(attacker);
        vm.expectRevert(CommerceEscrow.Unauthorized.selector);
        escrow.resolveDispute(id, PRICE);
    }

    // =====================================
    // STATE MACHINE SECURITY
    // =====================================

    function test_RevertDoubleAcceptance() public {
        uint256 id = accepted();

        vm.prank(seller);
        vm.expectRevert(CommerceEscrow.InvalidStatus.selector);
        escrow.acceptOrder(id);
    }

    function test_RevertDoublePayment() public {
        uint256 id = delivered();

        vm.startPrank(buyer);
        escrow.acceptDelivery(id);

        vm.expectRevert(CommerceEscrow.InvalidStatus.selector);
        escrow.acceptDelivery(id);
        vm.stopPrank();
    }

    function test_RevertDeliveryBeforeShipping() public {
        uint256 id = accepted();

        (uint256 expiry, bytes memory signature) = signDelivery(id, DELIVERY);
        vm.prank(courier);
        vm.expectRevert(CommerceEscrow.InvalidStatus.selector);
        escrow.confirmDelivery(id, DELIVERY, expiry, signature);
    }

    function test_RevertCancelAfterShipping() public {
        uint256 id = shipped();

        vm.prank(buyer);
        vm.expectRevert(CommerceEscrow.InvalidStatus.selector);
        escrow.cancelOrder(id);
    }

    function test_RevertSettlementDuringDispute() public {
        uint256 id = disputed();

        vm.prank(buyer);
        vm.expectRevert(CommerceEscrow.InvalidStatus.selector);
        escrow.acceptDelivery(id);
    }

    // =====================================
    // REFUNDS
    // =====================================

    function test_CancelBeforeAcceptance() public {
        uint256 id = create();

        vm.prank(buyer);
        escrow.cancelOrder(id);

        assertStatus(id, CommerceEscrow.Status.Cancelled);
        assertEq(token.balanceOf(buyer), INITIAL);
        assertEq(escrow.totalLocked(), 0);
    }

    function test_CancelAfterAcceptance() public {
        uint256 id = accepted();

        vm.prank(buyer);
        escrow.cancelOrder(id);

        assertEq(token.balanceOf(buyer), INITIAL);
        assertEq(token.balanceOf(seller), INITIAL);
        assertEq(escrow.totalLocked(), 0);
    }

    function test_RevertDoubleRefund() public {
        uint256 id = create();

        vm.startPrank(buyer);
        escrow.cancelOrder(id);

        vm.expectRevert(CommerceEscrow.InvalidStatus.selector);
        escrow.cancelOrder(id);
        vm.stopPrank();
    }

    // =====================================
    // DISPUTE RESOLUTION
    // =====================================

    function test_DisputeLocksFunds() public {
        uint256 id = disputed();

        assertStatus(id, CommerceEscrow.Status.Disputed);
        assertEq(escrow.totalLocked(), PRICE + GUARANTEE);
    }

    function test_DisputeBuyerWins() public {
        uint256 id = disputed();

        vm.prank(arbitrator);
        escrow.resolveDispute(id, PRICE + GUARANTEE);

        assertStatus(id, CommerceEscrow.Status.Resolved);
        assertEq(token.balanceOf(buyer), INITIAL + GUARANTEE);
        assertEq(token.balanceOf(seller), INITIAL - GUARANTEE);
        assertEq(escrow.totalLocked(), 0);
    }

    function test_DisputeSellerWins() public {
        uint256 id = disputed();

        vm.prank(arbitrator);
        escrow.resolveDispute(id, 0);

        assertEq(token.balanceOf(seller), INITIAL + PRICE);
        assertEq(escrow.totalLocked(), 0);
    }

    function test_RevertExcessiveResolution() public {
        uint256 id = disputed();

        vm.prank(arbitrator);
        vm.expectRevert(CommerceEscrow.InvalidAmount.selector);
        escrow.resolveDispute(id, PRICE + GUARANTEE + 1);
    }

    function test_RevertDoubleResolution() public {
        uint256 id = disputed();

        vm.startPrank(arbitrator);
        escrow.resolveDispute(id, PRICE);

        vm.expectRevert(CommerceEscrow.InvalidStatus.selector);
        escrow.resolveDispute(id, PRICE);
        vm.stopPrank();
    }

    // =====================================
    // TIMEOUTS
    // =====================================

    function test_AcceptanceTimeout() public {
        uint256 id = create();

        vm.warp(escrow.getOrder(id).deadline);
        escrow.processTimeout(id);

        assertStatus(id, CommerceEscrow.Status.Cancelled);
        assertEq(token.balanceOf(buyer), INITIAL);
    }

    function test_ShippingTimeout() public {
        uint256 id = accepted();

        vm.warp(escrow.getOrder(id).deadline);
        escrow.processTimeout(id);

        assertEq(token.balanceOf(buyer), INITIAL);
        assertEq(token.balanceOf(seller), INITIAL);
        assertEq(escrow.totalLocked(), 0);
    }

    function test_DeliveryTimeout() public {
        uint256 id = shipped();

        vm.warp(escrow.getOrder(id).deadline);
        escrow.processTimeout(id);

        assertStatus(id, CommerceEscrow.Status.Disputed);
        assertEq(escrow.totalLocked(), PRICE + GUARANTEE);
    }

    function test_InspectionTimeout() public {
        uint256 id = delivered();

        vm.warp(escrow.getOrder(id).deadline);
        escrow.processTimeout(id);

        assertStatus(id, CommerceEscrow.Status.Completed);
        assertEq(token.balanceOf(seller), INITIAL + PRICE);
        assertEq(escrow.totalLocked(), 0);
    }

    function test_RevertPrematureTimeout() public {
        uint256 id = create();

        vm.expectRevert(CommerceEscrow.DeadlineNotReached.selector);
        escrow.processTimeout(id);
    }

    // =====================================
    // FUND ISOLATION
    // =====================================

    function test_MultipleOrdersIsolation() public {
        uint256 first = delivered();
        uint256 second = accepted();

        assertEq(escrow.totalLocked(), 2 * (PRICE + GUARANTEE));

        vm.prank(buyer);
        escrow.acceptDelivery(first);

        assertStatus(second, CommerceEscrow.Status.Accepted);

        assertEq(escrow.totalLocked(), PRICE + GUARANTEE);

        assertTrue(escrow.isSolvent());
    }

    // =====================================
    // FUZZ TESTING
    // =====================================

    function testFuzz_DisputeFundConservation(uint256 buyerAmount) public {
        uint256 id = disputed();

        buyerAmount = bound(buyerAmount, 0, PRICE + GUARANTEE);

        vm.prank(arbitrator);
        escrow.resolveDispute(id, buyerAmount);

        assertEq(token.balanceOf(buyer) + token.balanceOf(seller), 2 * INITIAL);

        assertEq(escrow.totalLocked(), 0);
        assertEq(token.balanceOf(address(escrow)), 0);
        assertTrue(escrow.isSolvent());
    }

    function testFuzz_OrderAmounts(uint256 price, uint256 guarantee) public {
        price = bound(price, 1, INITIAL);
        guarantee = bound(guarantee, 1, price);

        vm.prank(buyer);
        uint256 id = escrow.createOrder(seller, courier, price, guarantee, PRODUCT);

        vm.prank(seller);
        escrow.acceptOrder(id);

        assertEq(escrow.totalLocked(), price + guarantee);

        vm.prank(buyer);
        escrow.cancelOrder(id);

        assertEq(token.balanceOf(buyer), INITIAL);
        assertEq(token.balanceOf(seller), INITIAL);
        assertEq(escrow.totalLocked(), 0);
    }

    function signDelivery(uint256 id, bytes32 evidence) internal returns (uint256 expiry, bytes memory signature) {
        expiry = block.timestamp + 1 hours;

        bytes32 digest = escrow.deliveryDigest(id, buyer, courier, evidence, expiry);

        (uint8 v, bytes32 r, bytes32 s) = vm.sign(BUYER_PK, digest);

        signature = abi.encodePacked(r, s, v);
    }

    function test_ValidDeliverySignature() public {
        uint256 id = shipped();

        (uint256 expiry, bytes memory signature) = signDelivery(id, DELIVERY);

        vm.prank(courier);
        escrow.confirmDelivery(id, DELIVERY, expiry, signature);

        assertStatus(id, CommerceEscrow.Status.Delivered);
    }

    function test_RevertForgedSignature() public {
        uint256 id = shipped();
        uint256 expiry = block.timestamp + 1 hours;

        bytes32 digest = escrow.deliveryDigest(id, buyer, courier, DELIVERY, expiry);

        (uint8 v, bytes32 r, bytes32 s) = vm.sign(0xBAD, digest);

        vm.prank(courier);
        vm.expectRevert(bytes4(keccak256("InvalidDeliverySignature()")));

        escrow.confirmDelivery(id, DELIVERY, expiry, abi.encodePacked(r, s, v));
    }

    function test_RevertExpiredSignature() public {
        uint256 id = shipped();

        (uint256 expiry, bytes memory signature) = signDelivery(id, DELIVERY);

        vm.warp(expiry);

        vm.prank(courier);
        vm.expectRevert(bytes4(keccak256("DeliverySignatureExpired()")));

        escrow.confirmDelivery(id, DELIVERY, expiry, signature);
    }

    function test_RevertCrossOrderReplay() public {
        uint256 first = shipped();
        uint256 second = shipped();

        (uint256 expiry, bytes memory signature) = signDelivery(first, DELIVERY);

        vm.prank(courier);
        vm.expectRevert(bytes4(keccak256("InvalidDeliverySignature()")));

        escrow.confirmDelivery(second, DELIVERY, expiry, signature);
    }

    function test_RevertModifiedEvidence() public {
        uint256 id = shipped();

        (uint256 expiry, bytes memory signature) = signDelivery(id, DELIVERY);

        vm.prank(courier);
        vm.expectRevert(bytes4(keccak256("InvalidDeliverySignature()")));

        escrow.confirmDelivery(id, keccak256("fake evidence"), expiry, signature);
    }

    function test_RevertDuplicateDeliveryProof() public {
        uint256 id = shipped();

        (uint256 expiry, bytes memory signature) = signDelivery(id, DELIVERY);

        vm.startPrank(courier);

        escrow.confirmDelivery(id, DELIVERY, expiry, signature);

        vm.expectRevert(CommerceEscrow.InvalidStatus.selector);
        escrow.confirmDelivery(id, DELIVERY, expiry, signature);

        vm.stopPrank();
    }

    function test_RevertCrossChainReplay() public {
        uint256 id = shipped();

        (uint256 expiry, bytes memory signature) = signDelivery(id, DELIVERY);

        vm.chainId(block.chainid + 1);

        vm.prank(courier);
        vm.expectRevert(bytes4(keccak256("InvalidDeliverySignature()")));

        escrow.confirmDelivery(id, DELIVERY, expiry, signature);
    }

    function test_RevertCrossContractReplay() public {
        uint256 id = shipped();

        CommerceEscrow other = new CommerceEscrow(address(token), address(registry));

        uint256 expiry = block.timestamp + 1 hours;

        bytes32 digest = other.deliveryDigest(id, buyer, courier, DELIVERY, expiry);

        (uint8 v, bytes32 r, bytes32 s) = vm.sign(BUYER_PK, digest);

        vm.prank(courier);
        vm.expectRevert(bytes4(keccak256("InvalidDeliverySignature()")));

        escrow.confirmDelivery(id, DELIVERY, expiry, abi.encodePacked(r, s, v));
    }
}
