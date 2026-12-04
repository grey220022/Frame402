// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Spending-capped shop. Balances are internal tokens, not native sats.
/// buy() moves that token balance and reverts when a product costs more than maxPerBuy.
contract ProductVault {
    address public owner;
    uint256 public maxPerBuy;
    uint256 public nextId = 1;

    struct Product {
        uint256 price;
        uint256 stock;
    }

    mapping(uint256 => Product) public products;
    mapping(address => uint256) public balanceOf;

    error OverCap();
    error Poor();
    error Empty();
    error Forbidden();

    constructor(uint256 cap) {
        owner = msg.sender;
        maxPerBuy = cap;
    }

    function setMaxPerBuy(uint256 cap) external {
        if (msg.sender != owner) revert Forbidden();
        maxPerBuy = cap;
    }

    function listProduct(uint256 price, uint256 stock) external returns (uint256 id) {
        if (msg.sender != owner) revert Forbidden();
        if (price == 0 || stock == 0) revert Empty();
        id = nextId++;
        products[id] = Product(price, stock);
    }

    function credit(address buyer, uint256 amount) external {
        if (msg.sender != owner) revert Forbidden();
        if (amount == 0) revert Empty();
        balanceOf[buyer] += amount;
    }

    function buy(uint256 id) external {
        Product storage p = products[id];
        uint256 price = p.price;
        if (price == 0 || p.stock == 0) revert Empty();
        if (price > maxPerBuy) revert OverCap();
        uint256 bal = balanceOf[msg.sender];
        if (bal < price) revert Poor();
        balanceOf[msg.sender] = bal - price;
        balanceOf[owner] += price;
        p.stock -= 1;
    }
}
