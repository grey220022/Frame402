export function capUpdateMessage(agentId: number, perBuyCap: number, perDayCap: number, issuedAt: string) {
  return [
    "Frame402 agent cap update",
    `agentId=${agentId}`,
    `perBuyCap=${perBuyCap}`,
    `perDayCap=${perDayCap}`,
    `issuedAt=${issuedAt}`,
  ].join("\n");
}

export function topUpMessage(agentId: number, sats: number, issuedAt: string) {
  return [
    "Frame402 agent top-up",
    `agentId=${agentId}`,
    `sats=${sats}`,
    `tokens=${sats}`,
    `issuedAt=${issuedAt}`,
  ].join("\n");
}
