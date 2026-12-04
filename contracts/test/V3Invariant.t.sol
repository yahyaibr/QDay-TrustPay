// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CommerceAccountFixture} from "./CommerceAccount.t.sol";
import {ProtectedCODFixture} from "./ProtectedCOD.t.sol";
import {CommerceAccount} from "../src/CommerceAccount.sol";
import {CommerceEscrow} from "../src/CommerceEscrow.sol";
import {ProtectedCOD} from "../src/ProtectedCOD.sol";

contract AccountHandler is Test {
    CommerceAccount immutable account;
    address immutable owner;
    address immutable key;
    address immutable seller;
    address immutable courier;
    bytes32 constant PRODUCT = keccak256("product");
    bytes32 constant LISTING = keccak256("listing");
    uint256 constant PRICE = 50e6;
    uint256 constant GUARANTEE = 1e6;
    uint256 public successful;
    mapping(bytes32 => uint256) public firstOrder;

    constructor(CommerceAccount target, address session, address merchant, address delivery) {
        account = target;
        owner = target.owner();
        key = session;
        seller = merchant;
        courier = delivery;
    }

    function buy(uint8 seed, bool substitute) external {
        bytes32 referenceId = bytes32(uint256(seed) % 16 + 1);
        uint256 policyId = account.policyId();
        vm.prank(key);
        try account.purchase(
            policyId, referenceId, seller, courier, PRICE, GUARANTEE, LISTING, substitute ? bytes32(0) : PRODUCT
        ) returns (
            uint256 order
        ) {
            assertFalse(substitute);
            assertEq(firstOrder[referenceId], 0);
            firstOrder[referenceId] = order;
            ++successful;
        } catch {}
    }

    function moveTime(uint8 daysForward) external {
        vm.warp(block.timestamp + bound(daysForward, 1, 11) * 1 days);
    }

    function replaceOrRevoke(bool replace) external {
        vm.prank(owner);
        if (replace) {
            account.authorize(
                CommerceAccount.Policy(
                    key,
                    seller,
                    courier,
                    keccak256(abi.encode(LISTING, PRICE, GUARANTEE, PRODUCT)),
                    50e6,
                    80e6,
                    100e6,
                    uint64(block.timestamp + 10 days),
                    8
                )
            );
        } else {
            account.revoke();
        }
    }

    function refund(uint256 seed) external {
        uint256 order = bound(seed, 1, successful + 1);
        try account.escrow().processTimeout(order) {} catch {}
    }
}

contract CommerceAccountInvariant is CommerceAccountFixture {
    AccountHandler handler;

    function setUp() public override {
        super.setUp();
        handler = new AccountHandler(account, key, seller, courier);
        targetContract(address(handler));
    }

    function invariant_SpendCapsAllowanceAndReplay() public view {
        assertLe(account.spent(), 100e6);
        assertLe(account.dailySpent(account.policyId(), block.timestamp / 1 days), 80e6);
        assertLe(account.ordersUsed(), 8);
        assertEq(account.spent(), account.ordersUsed() * PRICE);
        assertEq(escrow.nextOrderId(), handler.successful() + 1);
        for (uint256 i = 1; i <= 16; ++i) {
            bytes32 referenceId = bytes32(i);
            assertEq(account.purchaseOrders(referenceId), handler.firstOrder(referenceId));
        }
        assertEq(token.allowance(address(account), address(escrow)), 0);
    }

    function invariant_EscrowSolvencyAndAccountConservation() public view {
        assertTrue(escrow.isSolvent());
        assertEq(token.balanceOf(address(account)) + escrow.totalLocked(), 1000e6);
    }
}

contract CODHandler is Test {
    ProtectedCOD immutable cod;
    address immutable buyer;
    address immutable seller;
    address immutable courier;
    address immutable arbitrator;
    bytes32 constant EVIDENCE = keccak256("evidence");

    constructor(ProtectedCOD target, address purchaser, address merchant, address delivery, address judge) {
        cod = target;
        buyer = purchaser;
        seller = merchant;
        courier = delivery;
        arbitrator = judge;
    }

    function reserve(uint128 amount) external {
        amount = uint128(bound(amount, 1, 20e6));
        vm.prank(buyer);
        try cod.reserve(seller, courier, 100e6, amount, 10e6, EVIDENCE) {} catch {}
    }

    function transition(uint256 seed, uint8 action, uint128 share) external {
        uint256 order = bound(seed, 1, cod.nextOrderId() - 1);
        action %= 6;
        if (action == 0) {
            vm.prank(seller);
            try cod.accept(order) {} catch {}
        } else if (action == 1) {
            vm.prank(buyer);
            try cod.dispute(order, EVIDENCE) {} catch {}
        } else if (action == 2) {
            vm.prank(arbitrator);
            try cod.resolve(order, bound(share, 0, 30e6)) {} catch {}
        } else if (action == 3) {
            try cod.processTimeout(order) {} catch {}
        } else if (action == 4) {
            vm.prank(buyer);
            try cod.confirm(order) {} catch {}
        } else {
            uint256 expiry = block.timestamp + 1;
            bytes32 evidence = cod.cashEvidenceDigest(order, EVIDENCE);
            bytes32 digest = cod.deliveryDigest(order, buyer, courier, evidence, expiry);
            (uint8 v, bytes32 r, bytes32 s) = vm.sign(1234, digest);
            vm.prank(courier);
            try cod.attestCash(order, EVIDENCE, expiry, abi.encodePacked(r, s, v)) {} catch {}
        }
    }

    function moveTime(uint8 hoursForward) external {
        vm.warp(block.timestamp + bound(hoursForward, 1, 200) * 1 hours);
    }
}

contract ProtectedCODInvariant is ProtectedCODFixture {
    function setUp() public override {
        super.setUp();
        vm.prank(buyer);
        token.approve(address(cod), type(uint256).max);
        vm.prank(seller);
        token.approve(address(cod), type(uint256).max);
        targetContract(address(new CODHandler(cod, buyer, seller, courier, arbitrator)));
    }

    function invariant_AllOrdersMatchLockedBalanceAndPreserveFunds() public view {
        uint256 tracked;
        for (uint256 order = 1; order < cod.nextOrderId(); ++order) {
            (,,,, uint256 deposit, uint256 guarantee, uint256 locked,,, ProtectedCOD.Status status) = cod.orders(order);
            if (status == ProtectedCOD.Status.Reserved) {
                assertEq(locked, deposit);
            } else if (status == ProtectedCOD.Status.Settled) {
                assertEq(locked, 0);
            } else {
                assertEq(locked, deposit + guarantee);
            }
            tracked += locked;
        }
        assertEq(cod.totalLocked(), tracked);
        assertEq(token.balanceOf(address(cod)), tracked);
        assertEq(token.balanceOf(buyer) + token.balanceOf(seller) + tracked, 300e6);
    }
}
