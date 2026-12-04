// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {CommerceEscrow} from "./CommerceEscrow.sol";

/// @notice TrustPay commerce account with a single delegated entry point.
contract CommerceAccount is IERC1271, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Policy {
        address sessionKey;
        address seller;
        address courier;
        bytes32 metadataHash; // keccak256(abi.encode(listingRef, price, guarantee, productHash))
        uint128 perPurchase;
        uint128 daily;
        uint128 cumulative;
        uint64 expiresAt;
        uint64 maxOrders;
    }

    address public immutable owner;
    CommerceEscrow public immutable escrow;
    IERC20 public immutable token;
    uint256 public policyId;
    Policy public policy;
    bool public disabled;
    uint256 public spent;
    uint256 public ordersUsed;
    mapping(uint256 => mapping(uint256 => uint256)) public dailySpent;
    mapping(bytes32 => uint256) public purchaseOrders;

    error Unauthorized();
    error InvalidPolicy();
    error SpendingLimit();
    error PurchaseAlreadyExecuted();
    error ScopeMismatch();

    event PolicyAuthorized(uint256 indexed policyId, address indexed sessionKey, bytes32 indexed metadataHash);
    event PolicyRevoked(uint256 indexed policyId);
    event EmergencyStatusChanged(bool disabled);
    event PurchaseExecuted(
        uint256 indexed policyId, bytes32 indexed purchaseId, uint256 indexed orderId, uint256 price
    );

    constructor(address accountOwner, CommerceEscrow commerceEscrow) {
        if (accountOwner == address(0)) revert Unauthorized();
        owner = accountOwner;
        escrow = commerceEscrow;
        token = commerceEscrow.token();
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    function registerBuyer(bytes32 metadataHash) external onlyOwner {
        escrow.registry().register(metadataHash, false);
    }

    function authorize(Policy calldata nextPolicy) external onlyOwner {
        if (
            disabled || nextPolicy.sessionKey == address(0) || nextPolicy.sessionKey == owner
                || nextPolicy.seller == address(0) || nextPolicy.courier == address(0) || nextPolicy.maxOrders == 0
                || nextPolicy.metadataHash == bytes32(0) || nextPolicy.expiresAt <= block.timestamp
                || nextPolicy.perPurchase == 0 || nextPolicy.perPurchase > nextPolicy.daily
                || nextPolicy.daily > nextPolicy.cumulative
        ) revert InvalidPolicy();
        _revoke();
        ++policyId;
        policy = nextPolicy;
        spent = 0;
        ordersUsed = 0;
        emit PolicyAuthorized(policyId, nextPolicy.sessionKey, nextPolicy.metadataHash);
    }

    function revoke() external onlyOwner {
        _revoke();
    }

    function setEmergencyDisabled(bool status) external onlyOwner {
        if (status) _revoke();
        disabled = status;
        emit EmergencyStatusChanged(status);
    }

    function _revoke() internal {
        if (policy.sessionKey != address(0)) {
            delete policy;
            emit PolicyRevoked(policyId);
        }
    }

    function purchase(
        uint256 expectedPolicyId,
        bytes32 purchaseId,
        address seller,
        address courier,
        uint256 price,
        uint256 guarantee,
        bytes32 listingRef,
        bytes32 productHash
    ) external nonReentrant returns (uint256 orderId) {
        Policy memory active = policy;
        if (
            disabled || msg.sender != active.sessionKey || expectedPolicyId != policyId
                || block.timestamp >= active.expiresAt
        ) revert Unauthorized();
        if (seller != active.seller || courier != active.courier) {
            revert ScopeMismatch();
        }
        if (purchaseId == bytes32(0) || purchaseOrders[purchaseId] != 0) revert PurchaseAlreadyExecuted();

        uint256 day = block.timestamp / 1 days;
        if (
            ordersUsed >= active.maxOrders || price == 0 || price > active.perPurchase
                || spent + price > active.cumulative || dailySpent[policyId][day] + price > active.daily
        ) revert SpendingLimit();
        if (
            listingRef == bytes32(0) || productHash == bytes32(0)
                || keccak256(abi.encode(listingRef, price, guarantee, productHash)) != active.metadataHash
        ) revert ScopeMismatch();
        ++ordersUsed;
        spent += price;
        dailySpent[policyId][day] += price;

        orderId = _createOrder(seller, courier, price, guarantee, productHash);
        purchaseOrders[purchaseId] = orderId;
        emit PurchaseExecuted(policyId, purchaseId, orderId, price);
    }

    function ownerPurchase(address seller, address courier, uint256 price, uint256 guarantee, bytes32 productHash)
        external
        onlyOwner
        nonReentrant
        returns (uint256)
    {
        return _createOrder(seller, courier, price, guarantee, productHash);
    }

    function _createOrder(address seller, address courier, uint256 price, uint256 guarantee, bytes32 productHash)
        internal
        returns (uint256 orderId)
    {
        token.forceApprove(address(escrow), price);
        orderId = escrow.createOrder(seller, courier, price, guarantee, productHash);
        token.forceApprove(address(escrow), 0);
    }

    function withdraw(uint256 amount) external onlyOwner nonReentrant {
        token.safeTransfer(owner, amount);
    }

    function acceptDelivery(uint256 orderId) external onlyOwner {
        escrow.acceptDelivery(orderId);
    }

    function cancelOrder(uint256 orderId) external onlyOwner {
        escrow.cancelOrder(orderId);
    }

    function openDispute(uint256 orderId, bytes32 evidenceHash) external onlyOwner {
        escrow.openDispute(orderId, evidenceHash);
    }

    function deliveryOwnerDigest(bytes32 digest) public view returns (bytes32) {
        return keccak256(abi.encode("TrustPay CommerceAccount signature v1", block.chainid, address(this), digest));
    }

    function isValidSignature(bytes32 digest, bytes calldata signature) external view returns (bytes4) {
        return SignatureChecker.isValidSignatureNow(
            owner, MessageHashUtils.toEthSignedMessageHash(deliveryOwnerDigest(digest)), signature
        )
            ? IERC1271.isValidSignature.selector
            : bytes4(0xffffffff);
    }
}
