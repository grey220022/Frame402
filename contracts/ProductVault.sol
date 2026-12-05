// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Multi-agent marketplace treasury.
/// Each agent has its own token balance, per-buy cap, and daily cap.
/// For the hackathon demo, topUp(sats) credits the same number of tokens.
contract ProductVault {
    address public owner;
    uint256 public nextProductId = 1;
    uint256 public nextAgentId = 1;

    struct Product {
        uint256 price;
        uint256 stock;
    }

    struct Agent {
        bool exists;
        uint256 balance;
        uint256 maxPerBuy;
        uint256 maxPerDay;
        uint256 lastDay;
        uint256 spentToday;
    }

    mapping(uint256 => Product) public products;
    mapping(uint256 => Agent) public agents;

    error OverCap();
    error OverDailyCap();
    error Poor();
    error Empty();
    error Forbidden();
    error UnknownAgent();

    constructor() {
        owner = msg.sender;
    }

    function currentDay() public view returns (uint256) {
        return block.timestamp / 1 days;
    }

    function createAgent(uint256 maxPerBuy, uint256 maxPerDay) external returns (uint256 id) {
        if (msg.sender != owner) revert Forbidden();
        if (maxPerBuy == 0 || maxPerDay == 0) revert Empty();
        id = nextAgentId++;
        agents[id] = Agent({
            exists: true,
            balance: 0,
            maxPerBuy: maxPerBuy,
            maxPerDay: maxPerDay,
            lastDay: 0,
            spentToday: 0
        });
    }

    function setAgentCaps(uint256 agentId, uint256 maxPerBuy, uint256 maxPerDay) external {
        if (msg.sender != owner) revert Forbidden();
        Agent storage a = agents[agentId];
        if (!a.exists) revert UnknownAgent();
        if (maxPerBuy == 0 || maxPerDay == 0) revert Empty();
        a.maxPerBuy = maxPerBuy;
        a.maxPerDay = maxPerDay;
    }

    /// Demo top-up: anyone may credit `sats` tokens (1 claimed sat → 1 token).
    /// Cap changes stay owner-only via setAgentCaps.
    function topUp(uint256 agentId, uint256 sats) external {
        Agent storage a = agents[agentId];
        if (!a.exists) revert UnknownAgent();
        if (sats == 0) revert Empty();
        a.balance += sats;
    }

    function spentOnCurrentDay(uint256 agentId) public view returns (uint256) {
        Agent storage a = agents[agentId];
        if (!a.exists) revert UnknownAgent();
        return a.lastDay == currentDay() ? a.spentToday : 0;
    }

    function remainingToday(uint256 agentId) external view returns (uint256) {
        Agent storage a = agents[agentId];
        if (!a.exists) revert UnknownAgent();
        uint256 spent = a.lastDay == currentDay() ? a.spentToday : 0;
        if (spent >= a.maxPerDay) return 0;
        return a.maxPerDay - spent;
    }

    function listProduct(uint256 price, uint256 stock) external returns (uint256 id) {
        if (msg.sender != owner) revert Forbidden();
        if (price == 0 || stock == 0) revert Empty();
        id = nextProductId++;
        products[id] = Product(price, stock);
    }

    /// Anyone may execute a buy; spend is still gated by that agent's balance and caps.
    function buy(uint256 agentId, uint256 productId) external {
        Agent storage a = agents[agentId];
        if (!a.exists) revert UnknownAgent();
        Product storage p = products[productId];
        uint256 price = p.price;
        if (price == 0 || p.stock == 0) revert Empty();
        if (price > a.maxPerBuy) revert OverCap();
        uint256 day = currentDay();
        uint256 spent = a.lastDay == day ? a.spentToday : 0;
        if (spent + price > a.maxPerDay) revert OverDailyCap();
        if (a.balance < price) revert Poor();
        a.lastDay = day;
        a.spentToday = spent + price;
        a.balance -= price;
        p.stock -= 1;
    }
}
