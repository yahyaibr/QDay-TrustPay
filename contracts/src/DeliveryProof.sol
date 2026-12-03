// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";

abstract contract DeliveryProof is EIP712 {
    bytes32 public constant DELIVERY_TYPEHASH =
        keccak256("Delivery(uint256 orderId,address buyer,address courier,bytes32 evidenceHash,uint256 expiry)");

    error InvalidDeliverySignature();
    error DeliverySignatureExpired();

    constructor() EIP712("QDay TrustPay", "1") {}

    function deliveryDigest(uint256 orderId, address buyer, address courier, bytes32 evidenceHash, uint256 expiry)
        public
        view
        returns (bytes32)
    {
        return _hashTypedDataV4(keccak256(abi.encode(DELIVERY_TYPEHASH, orderId, buyer, courier, evidenceHash, expiry)));
    }

    function _verifyDeliveryProof(
        uint256 orderId,
        address buyer,
        address courier,
        bytes32 evidenceHash,
        uint256 expiry,
        bytes calldata signature
    ) internal view {
        if (block.timestamp >= expiry) {
            revert DeliverySignatureExpired();
        }

        bytes32 digest = deliveryDigest(orderId, buyer, courier, evidenceHash, expiry);

        if (!SignatureChecker.isValidSignatureNow(buyer, digest, signature)) {
            revert InvalidDeliverySignature();
        }
    }
}
