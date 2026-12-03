// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";

contract IdentityRegistry is AccessControl {
    bytes32 public constant BUYER_ROLE = keccak256("BUYER_ROLE");

    bytes32 public constant SELLER_ROLE = keccak256("SELLER_ROLE");

    bytes32 public constant COURIER_ROLE = keccak256("COURIER_ROLE");

    bytes32 public constant ARBITRATOR_ROLE = keccak256("ARBITRATOR_ROLE");

    struct Profile {
        bytes32 metadataHash;
        uint256 registeredAt;
        bool active;
    }

    mapping(address => Profile) public profiles;

    uint256 public totalUsers;

    error InvalidAddress();
    error InvalidMetadata();
    error AlreadyRegistered();
    error NotRegistered();
    error InvalidStatus();
    error InvalidRole();

    event UserRegistered(address indexed user, bytes32 metadataHash);

    event UserStatusChanged(address indexed user, bool active);

    event MetadataUpdated(address indexed user, bytes32 metadataHash);

    constructor(address admin) {
        if (admin == address(0)) {
            revert InvalidAddress();
        }

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function register(bytes32 metadataHash, bool asSeller) external {
        if (metadataHash == bytes32(0)) {
            revert InvalidMetadata();
        }

        if (profiles[msg.sender].registeredAt != 0) {
            revert AlreadyRegistered();
        }

        profiles[msg.sender] = Profile({metadataHash: metadataHash, registeredAt: block.timestamp, active: true});

        totalUsers++;

        _grantRole(BUYER_ROLE, msg.sender);

        if (asSeller) {
            _grantRole(SELLER_ROLE, msg.sender);
        }

        emit UserRegistered(msg.sender, metadataHash);
    }

    function enableSeller() external {
        if (!profiles[msg.sender].active) {
            revert InvalidStatus();
        }

        _grantRole(SELLER_ROLE, msg.sender);
    }

    function authorizeRole(address user, bytes32 role) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (!profiles[user].active) {
            revert InvalidStatus();
        }

        if (role != COURIER_ROLE && role != ARBITRATOR_ROLE) revert InvalidRole();

        _grantRole(role, user);
    }

    function setUserStatus(address user, bool active) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (profiles[user].registeredAt == 0) {
            revert NotRegistered();
        }

        if (profiles[user].active == active) {
            revert InvalidStatus();
        }

        profiles[user].active = active;

        if (!active) {
            _revokeRole(COURIER_ROLE, user);
            _revokeRole(ARBITRATOR_ROLE, user);
        }

        emit UserStatusChanged(user, active);
    }

    function updateMetadata(bytes32 metadataHash) external {
        if (!profiles[msg.sender].active) {
            revert InvalidStatus();
        }

        if (metadataHash == bytes32(0)) {
            revert InvalidMetadata();
        }

        profiles[msg.sender].metadataHash = metadataHash;

        emit MetadataUpdated(msg.sender, metadataHash);
    }

    function isAuthorized(address user, bytes32 role) external view returns (bool) {
        return profiles[user].active && hasRole(role, user);
    }
}
