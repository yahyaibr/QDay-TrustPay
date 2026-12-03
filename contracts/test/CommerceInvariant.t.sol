// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "forge-std/StdInvariant.sol";
import "../src/IdentityRegistry.sol";
import "../src/CommerceEscrow.sol";
import "./mocks/MockTUSD8.sol";

contract CommerceHandler is Test {
    CommerceEscrow public escrow;
    MockTUSD8 public token;

    address public buyer;
    address public seller;
    address public courier;
    address public arbitrator;

    uint256[] public orderIds;

    constructor(CommerceEscrow e, MockTUSD8 t, address b, address s, address c, address a) {
        escrow = e;
        token = t;
        buyer = b;
        seller = s;
        courier = c;
        arbitrator = a;
    }

    function createOrder(uint256 price, uint256 guarantee) external {
        if (orderIds.length >= 64) return;

        uint256 maxPrice = token.balanceOf(buyer);
        if (maxPrice == 0) return;

        price = bound(price, 1, maxPrice);
        guarantee = bound(guarantee, 1, price);

        vm.prank(buyer);
        uint256 id = escrow.createOrder(seller, courier, price, guarantee, keccak256("product"));

        orderIds.push(id);
    }

    function acceptOrder(uint256 seed) external {
        if (orderIds.length == 0) return;

        uint256 id = orderIds[seed % orderIds.length];
        CommerceEscrow.Order memory o = escrow.getOrder(id);

        if (o.status != CommerceEscrow.Status.Created) return;
        if (block.timestamp >= o.deadline) return;
        if (token.balanceOf(seller) < o.sellerGuarantee) return;

        vm.prank(seller);
        escrow.acceptOrder(id);
    }

    function shipOrder(uint256 seed) external {
        if (orderIds.length == 0) return;

        uint256 id = orderIds[seed % orderIds.length];
        CommerceEscrow.Order memory o = escrow.getOrder(id);

        if (o.status != CommerceEscrow.Status.Accepted) return;
        if (block.timestamp >= o.deadline) return;

        vm.prank(seller);
        escrow.markShipped(id, keccak256("shipping"));
    }

    function deliverOrder(uint256 seed) external {
        if (orderIds.length == 0) return;

        uint256 id = orderIds[seed % orderIds.length];
        CommerceEscrow.Order memory o = escrow.getOrder(id);

        if (o.status != CommerceEscrow.Status.Shipped) return;
        if (block.timestamp >= o.deadline) return;

        bytes32 evidence = keccak256("delivery");
        uint256 expiry = block.timestamp + 1 hours;

        bytes32 digest = escrow.deliveryDigest(id, buyer, courier, evidence, expiry);

        (uint8 v, bytes32 r, bytes32 s) = vm.sign(0xA11CE, digest);

        bytes memory signature = abi.encodePacked(r, s, v);

        vm.prank(courier);
        escrow.confirmDelivery(id, evidence, expiry, signature);
    }

    function completeOrder(uint256 seed) external {
        if (orderIds.length == 0) return;

        uint256 id = orderIds[seed % orderIds.length];

        if (escrow.getOrder(id).status != CommerceEscrow.Status.Delivered) return;

        vm.prank(buyer);
        escrow.acceptDelivery(id);
    }

    function cancelOrder(uint256 seed) external {
        if (orderIds.length == 0) return;

        uint256 id = orderIds[seed % orderIds.length];
        CommerceEscrow.Status status = escrow.getOrder(id).status;

        if (status != CommerceEscrow.Status.Created && status != CommerceEscrow.Status.Accepted) return;

        vm.prank(buyer);
        escrow.cancelOrder(id);
    }

    function disputeOrder(uint256 seed) external {
        if (orderIds.length == 0) return;

        uint256 id = orderIds[seed % orderIds.length];
        CommerceEscrow.Order memory o = escrow.getOrder(id);

        if (o.status != CommerceEscrow.Status.Shipped && o.status != CommerceEscrow.Status.Delivered) return;

        if (o.status == CommerceEscrow.Status.Delivered && block.timestamp >= o.deadline) return;

        vm.prank(buyer);
        escrow.openDispute(id, keccak256("evidence"));
    }

    function resolveOrder(uint256 seed, uint256 amount) external {
        if (orderIds.length == 0) return;

        uint256 id = orderIds[seed % orderIds.length];
        CommerceEscrow.Order memory o = escrow.getOrder(id);

        if (o.status != CommerceEscrow.Status.Disputed) return;

        amount = bound(amount, 0, o.lockedAmount);

        vm.prank(arbitrator);
        escrow.resolveDispute(id, amount);
    }

    function advanceTime(uint256 secondsForward) external {
        secondsForward = bound(secondsForward, 1, 30 days);
        vm.warp(block.timestamp + secondsForward);
    }

    function timeoutOrder(uint256 seed) external {
        if (orderIds.length == 0) return;

        uint256 id = orderIds[seed % orderIds.length];
        CommerceEscrow.Order memory o = escrow.getOrder(id);

        if (block.timestamp < o.deadline) return;

        if (
            o.status != CommerceEscrow.Status.Created && o.status != CommerceEscrow.Status.Accepted
                && o.status != CommerceEscrow.Status.Shipped && o.status != CommerceEscrow.Status.Delivered
        ) return;

        escrow.processTimeout(id);
    }
}

contract CommerceInvariantTest is StdInvariant, Test {
    IdentityRegistry registry;
    CommerceEscrow escrow;
    MockTUSD8 token;
    CommerceHandler handler;

    address admin = makeAddr("admin");
    address buyer = vm.addr(0xA11CE);
    address seller = makeAddr("seller");
    address courier = makeAddr("courier");
    address arbitrator = makeAddr("arbitrator");

    uint256 constant INITIAL = 1000000e6;

    function setUp() public {
        registry = new IdentityRegistry(admin);
        token = new MockTUSD8();

        escrow = new CommerceEscrow(address(token), address(registry));

        register(buyer, false);
        register(seller, true);
        register(courier, false);
        register(arbitrator, false);

        bytes32 courierRole = registry.COURIER_ROLE();
        bytes32 arbitratorRole = registry.ARBITRATOR_ROLE();

        vm.startPrank(admin);
        registry.authorizeRole(courier, courierRole);
        registry.authorizeRole(arbitrator, arbitratorRole);
        vm.stopPrank();

        token.mint(buyer, INITIAL);
        token.mint(seller, INITIAL);

        vm.prank(buyer);
        token.approve(address(escrow), type(uint256).max);

        vm.prank(seller);
        token.approve(address(escrow), type(uint256).max);

        handler = new CommerceHandler(escrow, token, buyer, seller, courier, arbitrator);

        bytes4[] memory selectors = new bytes4[](10);

        selectors[0] = handler.createOrder.selector;
        selectors[1] = handler.acceptOrder.selector;
        selectors[2] = handler.shipOrder.selector;
        selectors[3] = handler.deliverOrder.selector;
        selectors[4] = handler.completeOrder.selector;
        selectors[5] = handler.cancelOrder.selector;
        selectors[6] = handler.disputeOrder.selector;
        selectors[7] = handler.resolveOrder.selector;
        selectors[8] = handler.advanceTime.selector;
        selectors[9] = handler.timeoutOrder.selector;

        targetContract(address(handler));

        targetSelector(FuzzSelector({addr: address(handler), selectors: selectors}));
    }

    function register(address user, bool asSeller) internal {
        vm.prank(user);
        registry.register(keccak256("profile"), asSeller);
    }

    function invariant_EscrowSolvency() public view {
        assertTrue(escrow.isSolvent());

        assertEq(token.balanceOf(address(escrow)), escrow.totalLocked());
    }

    function invariant_TotalFundConservation() public view {
        assertEq(token.balanceOf(buyer) + token.balanceOf(seller) + token.balanceOf(address(escrow)), 2 * INITIAL);
    }

    function invariant_OrderAccounting() public view {
        uint256 sum;

        for (uint256 id = 1; id < escrow.nextOrderId(); id++) {
            CommerceEscrow.Order memory o = escrow.getOrder(id);

            sum += o.lockedAmount;

            if (
                o.status == CommerceEscrow.Status.Completed || o.status == CommerceEscrow.Status.Cancelled
                    || o.status == CommerceEscrow.Status.Resolved
            ) {
                assertEq(o.lockedAmount, 0);
            } else if (o.status == CommerceEscrow.Status.Created) {
                assertEq(o.lockedAmount, o.price);
            } else {
                assertEq(o.lockedAmount, o.price + o.sellerGuarantee);
            }
        }

        assertEq(sum, escrow.totalLocked());
    }
}
