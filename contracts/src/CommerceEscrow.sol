// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./IdentityRegistry.sol";

import "./DeliveryProof.sol";

contract CommerceEscrow is ReentrancyGuard, DeliveryProof {
    using SafeERC20 for IERC20;

    IERC20 public immutable token;
    IdentityRegistry public immutable registry;

    uint256 public constant ACCEPTANCE_PERIOD = 1 days;
    uint256 public constant SHIPPING_PERIOD = 3 days;
    uint256 public constant DELIVERY_PERIOD = 14 days;
    uint256 public constant INSPECTION_PERIOD = 2 days;

    uint256 public nextOrderId = 1;
    uint256 public totalLocked;

    enum Status {
        Created,
        Accepted,
        Shipped,
        Delivered,
        Completed,
        Cancelled,
        Disputed,
        Resolved
    }

    struct Order {
        address buyer;
        address seller;
        address courier;
        uint256 price;
        uint256 sellerGuarantee;
        uint256 lockedAmount;
        uint256 deadline;
        bytes32 productHash;
        bytes32 shippingHash;
        bytes32 deliveryHash;
        Status status;
    }

    mapping(uint256 => Order) public orders;

    error InvalidAddress();
    error InvalidAmount();
    error InvalidEvidence();
    error InvalidOrder();
    error InvalidStatus();
    error Unauthorized();
    error DeadlineExpired();
    error DeadlineNotReached();
    error UnsupportedTokenBehavior();

    event OrderCreated(
        uint256 indexed orderId, address indexed buyer, address indexed seller, uint256 price, uint256 guarantee
    );

    event OrderAccepted(uint256 indexed orderId);

    event OrderShipped(uint256 indexed orderId, bytes32 shippingHash);

    event OrderDelivered(uint256 indexed orderId, bytes32 deliveryHash);

    event OrderCompleted(uint256 indexed orderId);
    event OrderCancelled(uint256 indexed orderId);

    event DisputeOpened(uint256 indexed orderId, address indexed openedBy, bytes32 evidenceHash);

    event OrderResolved(uint256 indexed orderId, uint256 buyerAmount, uint256 sellerAmount);

    constructor(address tokenAddress, address registryAddress) {
        if (tokenAddress.code.length == 0 || registryAddress.code.length == 0) revert InvalidAddress();

        token = IERC20(tokenAddress);
        registry = IdentityRegistry(registryAddress);
    }

    modifier validOrder(uint256 orderId) {
        if (orders[orderId].buyer == address(0)) {
            revert InvalidOrder();
        }
        _;
    }

    function _deposit(uint256 amount) internal {
        uint256 beforeBalance = token.balanceOf(address(this));

        token.safeTransferFrom(msg.sender, address(this), amount);

        uint256 received = token.balanceOf(address(this)) - beforeBalance;

        if (received != amount) {
            revert UnsupportedTokenBehavior();
        }

        totalLocked += amount;
    }

    function createOrder(address seller, address courier, uint256 price, uint256 guarantee, bytes32 productHash)
        external
        nonReentrant
        returns (uint256 orderId)
    {
        if (
            seller == address(0) || courier == address(0) || seller == msg.sender || courier == seller
                || courier == msg.sender
        ) revert InvalidAddress();

        if (price == 0 || guarantee == 0 || guarantee > price) {
            revert InvalidAmount();
        }

        if (productHash == bytes32(0)) {
            revert InvalidEvidence();
        }

        if (
            !registry.isAuthorized(msg.sender, registry.BUYER_ROLE())
                || !registry.isAuthorized(seller, registry.SELLER_ROLE())
                || !registry.isAuthorized(courier, registry.COURIER_ROLE())
        ) revert Unauthorized();

        orderId = nextOrderId++;

        orders[orderId] = Order({
            buyer: msg.sender,
            seller: seller,
            courier: courier,
            price: price,
            sellerGuarantee: guarantee,
            lockedAmount: price,
            deadline: block.timestamp + ACCEPTANCE_PERIOD,
            productHash: productHash,
            shippingHash: bytes32(0),
            deliveryHash: bytes32(0),
            status: Status.Created
        });

        _deposit(price);

        emit OrderCreated(orderId, msg.sender, seller, price, guarantee);
    }

    function acceptOrder(uint256 orderId) external nonReentrant validOrder(orderId) {
        Order storage o = orders[orderId];

        if (msg.sender != o.seller || !registry.isAuthorized(msg.sender, registry.SELLER_ROLE())) {
            revert Unauthorized();
        }

        if (o.status != Status.Created) {
            revert InvalidStatus();
        }

        if (block.timestamp >= o.deadline) {
            revert DeadlineExpired();
        }

        o.status = Status.Accepted;
        o.deadline = block.timestamp + SHIPPING_PERIOD;
        o.lockedAmount += o.sellerGuarantee;

        _deposit(o.sellerGuarantee);

        emit OrderAccepted(orderId);
    }

    function markShipped(uint256 orderId, bytes32 shippingHash) external validOrder(orderId) {
        Order storage o = orders[orderId];

        if (msg.sender != o.seller || !registry.isAuthorized(msg.sender, registry.SELLER_ROLE())) {
            revert Unauthorized();
        }

        if (o.status != Status.Accepted) {
            revert InvalidStatus();
        }

        if (block.timestamp >= o.deadline) {
            revert DeadlineExpired();
        }

        if (shippingHash == bytes32(0)) {
            revert InvalidEvidence();
        }

        o.shippingHash = shippingHash;
        o.status = Status.Shipped;
        o.deadline = block.timestamp + DELIVERY_PERIOD;

        emit OrderShipped(orderId, shippingHash);
    }

    function confirmDelivery(uint256 orderId, bytes32 deliveryHash, uint256 expiry, bytes calldata signature)
        external
        validOrder(orderId)
    {
        Order storage o = orders[orderId];

        if (msg.sender != o.courier || !registry.isAuthorized(msg.sender, registry.COURIER_ROLE())) {
            revert Unauthorized();
        }

        if (o.status != Status.Shipped) {
            revert InvalidStatus();
        }

        if (block.timestamp >= o.deadline) {
            revert DeadlineExpired();
        }

        if (deliveryHash == bytes32(0)) {
            revert InvalidEvidence();
        }

        _verifyDeliveryProof(orderId, o.buyer, o.courier, deliveryHash, expiry, signature);

        o.deliveryHash = deliveryHash;
        o.status = Status.Delivered;
        o.deadline = block.timestamp + INSPECTION_PERIOD;

        emit OrderDelivered(orderId, deliveryHash);
    }

    function acceptDelivery(uint256 orderId) external nonReentrant validOrder(orderId) {
        Order storage o = orders[orderId];

        if (msg.sender != o.buyer) {
            revert Unauthorized();
        }

        if (o.status != Status.Delivered) {
            revert InvalidStatus();
        }

        uint256 amount = o.lockedAmount;

        _settle(o, Status.Completed, 0, amount);

        emit OrderCompleted(orderId);
    }

    function cancelOrder(uint256 orderId) external nonReentrant validOrder(orderId) {
        Order storage o = orders[orderId];

        if (msg.sender != o.buyer) {
            revert Unauthorized();
        }

        if (o.status != Status.Created && o.status != Status.Accepted) revert InvalidStatus();

        uint256 sellerRefund = o.status == Status.Accepted ? o.sellerGuarantee : 0;

        _settle(o, Status.Cancelled, o.price, sellerRefund);

        emit OrderCancelled(orderId);
    }

    function openDispute(uint256 orderId, bytes32 evidenceHash) external validOrder(orderId) {
        Order storage o = orders[orderId];

        if (msg.sender != o.buyer && msg.sender != o.seller) revert Unauthorized();

        if (o.status != Status.Shipped && o.status != Status.Delivered) revert InvalidStatus();

        if (o.status == Status.Delivered && block.timestamp >= o.deadline) revert DeadlineExpired();

        if (evidenceHash == bytes32(0)) {
            revert InvalidEvidence();
        }

        o.status = Status.Disputed;

        emit DisputeOpened(orderId, msg.sender, evidenceHash);
    }

    function processTimeout(uint256 orderId) external nonReentrant validOrder(orderId) {
        Order storage o = orders[orderId];

        if (block.timestamp < o.deadline) {
            revert DeadlineNotReached();
        }

        if (o.status == Status.Created) {
            _settle(o, Status.Cancelled, o.price, 0);

            emit OrderCancelled(orderId);
        } else if (o.status == Status.Accepted) {
            _settle(o, Status.Cancelled, o.price, o.sellerGuarantee);

            emit OrderCancelled(orderId);
        } else if (o.status == Status.Shipped) {
            o.status = Status.Disputed;

            emit DisputeOpened(orderId, msg.sender, keccak256("DELIVERY_TIMEOUT"));
        } else if (o.status == Status.Delivered) {
            uint256 amount = o.lockedAmount;

            _settle(o, Status.Completed, 0, amount);

            emit OrderCompleted(orderId);
        } else {
            revert InvalidStatus();
        }
    }

    function resolveDispute(uint256 orderId, uint256 buyerAmount) external nonReentrant validOrder(orderId) {
        Order storage o = orders[orderId];

        if (
            !registry.isAuthorized(msg.sender, registry.ARBITRATOR_ROLE()) || msg.sender == o.buyer
                || msg.sender == o.seller || msg.sender == o.courier
        ) revert Unauthorized();

        if (o.status != Status.Disputed) {
            revert InvalidStatus();
        }

        if (buyerAmount > o.lockedAmount) {
            revert InvalidAmount();
        }

        uint256 sellerAmount = o.lockedAmount - buyerAmount;

        _settle(o, Status.Resolved, buyerAmount, sellerAmount);

        emit OrderResolved(orderId, buyerAmount, sellerAmount);
    }

    function _settle(Order storage o, Status finalStatus, uint256 buyerAmount, uint256 sellerAmount) internal {
        uint256 amount = o.lockedAmount;

        if (buyerAmount + sellerAmount != amount) {
            revert InvalidAmount();
        }

        o.status = finalStatus;
        o.lockedAmount = 0;

        totalLocked -= amount;

        if (buyerAmount > 0) {
            token.safeTransfer(o.buyer, buyerAmount);
        }

        if (sellerAmount > 0) {
            token.safeTransfer(o.seller, sellerAmount);
        }
    }

    function isSolvent() external view returns (bool) {
        return token.balanceOf(address(this)) >= totalLocked;
    }

    function getOrder(uint256 orderId) external view validOrder(orderId) returns (Order memory) {
        return orders[orderId];
    }
}
