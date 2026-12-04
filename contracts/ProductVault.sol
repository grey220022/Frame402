// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Spending-capped shop. Balances are internal tokens, not native sats.
/// buy() moves that token balance and enforces both per-buy and per-day limits.
contract ProductVault {
    address public owner;
    uint256 public maxPerBuy;
    uint256 public maxPerDay;
    uint256 public nextId = 1;

    struct Product {
        uint256 price;
        uint256 stock;
    }

    mapping(uint256 => Product) public products;
    mapping(address => uint256) public balanceOf;
    mapping(address => uint256) public lastDay;
    mapping(address => uint256) public spentToday;

    error OverCap();
    error OverDailyCap();
    error Poor();
    error Empty();
    error Forbidden();

    constructor(uint256 perBuyCap, uint256 perDayCap) {
        owner = msg.sender;
        maxPerBuy = perBuyCap;
        maxPerDay = perDayCap;
    }

    function setCaps(uint256 perBuyCap, uint256 perDayCap) external {
        if (msg.sender != owner) revert Forbidden();
        maxPerBuy = perBuyCap;
        maxPerDay = perDayCap;
    }

    function setMaxPerBuy(uint256 cap) external {
        if (msg.sender != owner) revert Forbidden();
        maxPerBuy = cap;
    }

    function setMaxPerDay(uint256 cap) external {
        if (msg.sender != owner) revert Forbidden();
        maxPerDay = cap;
    }

    function currentDay() public view returns (uint256) {
        return block.timestamp / 1 days;
    }

    function remainingToday(address buyer) external view returns (uint256) {
        uint256 spent = spentOnCurrentDay(buyer);
        if (spent >= maxPerDay) return 0;
        return maxPerDay - spent;
    }

    function spentOnCurrentDay(address buyer) public view returns (uint256) {
        return lastDay[buyer] == currentDay() ? spentToday[buyer] : 0;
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
        uint256 day = currentDay();
        uint256 spent = lastDay[msg.sender] == day ? spentToday[msg.sender] : 0;
        if (spent + price > maxPerDay) revert OverDailyCap();
        uint256 bal = balanceOf[msg.sender];
        if (bal < price) revert Poor();
        lastDay[msg.sender] = day;
        spentToday[msg.sender] = spent + price;
        balanceOf[msg.sender] = bal - price;
        balanceOf[owner] += price;
        p.stock -= 1;
    }
}
