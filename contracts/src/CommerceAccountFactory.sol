// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {CommerceEscrow} from "./CommerceEscrow.sol";
import {CommerceAccount} from "./CommerceAccount.sol";

contract CommerceAccountFactory {
    CommerceEscrow public immutable escrow;
    mapping(address => CommerceAccount) public accounts;

    event AccountCreated(address indexed owner, address indexed account);

    constructor(CommerceEscrow commerceEscrow) {
        escrow = commerceEscrow;
    }

    function createAccount() external returns (CommerceAccount account) {
        account = accounts[msg.sender];
        if (address(account) == address(0)) {
            account = new CommerceAccount(msg.sender, escrow);
            accounts[msg.sender] = account;
            emit AccountCreated(msg.sender, address(account));
        }
    }
}
