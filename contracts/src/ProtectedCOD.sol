// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {CommerceEscrow} from "./CommerceEscrow.sol";
import {IdentityRegistry} from "./IdentityRegistry.sol";
import {DeliveryProof} from "./DeliveryProof.sol";

/// @notice Optional collateral escrow for orders whose balance is collected offline.
contract ProtectedCOD is ReentrancyGuard, DeliveryProof {
    using SafeERC20 for IERC20;

    enum Status {
        Missing,
        Reserved,
        Accepted,
        Attested,
        Disputed,
        Settled
    }

    struct Order {
        address buyer;
        address seller;
        address courier;
        uint256 price;
        uint256 deposit;
        uint256 guarantee;
        uint256 locked;
        uint256 deadline;
        bytes32 termsHash;
        Status status;
    }

    IERC20 public immutable token;
    IdentityRegistry public immutable registry;
    uint256 public nextOrderId = 1;
    uint256 public totalLocked;
    uint256 public constant DISPUTE_WINDOW = 30 days;
    mapping(uint256 => Order) public orders;

    error InvalidTerms();
    error InvalidState();
    error Unauthorized();
    error InvalidDeposit();

    event Reserved(uint256 indexed orderId, address indexed buyer, address indexed seller);
    event Accepted(uint256 indexed orderId);
    event CashAttested(uint256 indexed orderId, uint256 amount, bytes32 indexed evidenceHash);
    event Disputed(uint256 indexed orderId, bytes32 indexed evidenceHash);
    event DisputeExpired(uint256 indexed orderId);
    event Settled(uint256 indexed orderId, uint256 toBuyer, uint256 toSeller);

    constructor(CommerceEscrow commerceEscrow) {
        token = commerceEscrow.token();
        registry = commerceEscrow.registry();
    }

    function reserve(
        address seller,
        address courier,
        uint256 price,
        uint256 deposit,
        uint256 guarantee,
        bytes32 termsHash
    ) external nonReentrant returns (uint256 id) {
        if (
            deposit == 0 || deposit >= price || guarantee == 0 || guarantee > price
                || guarantee > type(uint256).max - deposit || termsHash == bytes32(0) || seller == courier
                || seller == msg.sender || courier == msg.sender
        ) revert InvalidTerms();
        if (
            !registry.isAuthorized(msg.sender, registry.BUYER_ROLE())
                || !registry.isAuthorized(seller, registry.SELLER_ROLE())
                || !registry.isAuthorized(courier, registry.COURIER_ROLE())
        ) revert Unauthorized();
        id = nextOrderId++;
        orders[id] = Order(
            msg.sender,
            seller,
            courier,
            price,
            deposit,
            guarantee,
            deposit,
            block.timestamp + 1 days,
            termsHash,
            Status.Reserved
        );
        _deposit(deposit);
        emit Reserved(id, msg.sender, seller);
    }

    function accept(uint256 id) external nonReentrant {
        Order storage order = orders[id];
        if (msg.sender != order.seller || !registry.isAuthorized(msg.sender, registry.SELLER_ROLE())) {
            revert Unauthorized();
        }
        _requireOpen(order, Status.Reserved);
        order.status = Status.Accepted;
        order.deadline = block.timestamp + 14 days;
        order.locked += order.guarantee;
        _deposit(order.guarantee);
        emit Accepted(id);
    }

    function cashEvidenceDigest(uint256 id, bytes32 evidenceHash) public view returns (bytes32) {
        Order storage order = orders[id];
        return
            keccak256(
                abi.encode("TrustPay COD cash receipt", order.termsHash, order.price - order.deposit, evidenceHash)
            );
    }

    function attestCash(uint256 id, bytes32 evidenceHash, uint256 expiry, bytes calldata buyerSignature)
        external
        nonReentrant
    {
        Order storage order = orders[id];
        _requireOpen(order, Status.Accepted);
        if (msg.sender != order.courier || !registry.isAuthorized(msg.sender, registry.COURIER_ROLE())) {
            revert Unauthorized();
        }
        if (evidenceHash == bytes32(0) || expiry > order.deadline) revert InvalidTerms();
        _verifyDeliveryProof(
            id, order.buyer, order.courier, cashEvidenceDigest(id, evidenceHash), expiry, buyerSignature
        );
        order.status = Status.Attested;
        order.deadline = block.timestamp + 2 days;
        emit CashAttested(id, order.price - order.deposit, evidenceHash);
    }

    function confirm(uint256 id) external nonReentrant {
        Order storage order = orders[id];
        if (msg.sender != order.buyer) revert Unauthorized();
        if (order.status != Status.Attested) revert InvalidState();
        _settle(id, order, 0);
    }

    function dispute(uint256 id, bytes32 evidenceHash) external nonReentrant {
        Order storage order = orders[id];
        if (msg.sender != order.buyer && msg.sender != order.seller) revert Unauthorized();
        if (
            (order.status != Status.Accepted && order.status != Status.Attested) || block.timestamp >= order.deadline
                || evidenceHash == bytes32(0)
        ) revert InvalidState();
        order.status = Status.Disputed;
        order.deadline = block.timestamp + DISPUTE_WINDOW;
        emit Disputed(id, evidenceHash);
    }

    function processTimeout(uint256 id) external nonReentrant {
        Order storage order = orders[id];
        if (block.timestamp < order.deadline) revert InvalidState();
        if (order.status == Status.Reserved || order.status == Status.Accepted) {
            _settle(id, order, order.deposit);
        } else if (order.status == Status.Attested) {
            _settle(id, order, 0);
        } else if (order.status == Status.Disputed) {
            // Arbitration timed out. Return each party's original collateral.
            _settle(id, order, order.deposit);
            emit DisputeExpired(id);
        } else {
            revert InvalidState();
        }
    }

    function resolve(uint256 id, uint256 buyerShare) external nonReentrant {
        Order storage order = orders[id];
        if (
            !registry.isAuthorized(msg.sender, registry.ARBITRATOR_ROLE()) || msg.sender == order.buyer
                || msg.sender == order.seller || msg.sender == order.courier
        ) revert Unauthorized();
        _requireOpen(order, Status.Disputed);
        if (buyerShare > order.locked) revert InvalidState();
        _settle(id, order, buyerShare);
    }

    function _requireOpen(Order storage order, Status status) private view {
        if (order.status != status || block.timestamp >= order.deadline) revert InvalidState();
    }

    function _deposit(uint256 amount) private {
        uint256 beforeBalance = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), amount);
        if (token.balanceOf(address(this)) - beforeBalance != amount) revert InvalidDeposit();
        totalLocked += amount;
    }

    function _settle(uint256 id, Order storage order, uint256 buyerShare) private {
        uint256 sellerShare = order.locked - buyerShare;
        totalLocked -= order.locked;
        order.locked = 0;
        order.status = Status.Settled;
        if (buyerShare != 0) token.safeTransfer(order.buyer, buyerShare);
        if (sellerShare != 0) token.safeTransfer(order.seller, sellerShare);
        emit Settled(id, buyerShare, sellerShare);
    }
}
