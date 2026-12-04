export function capUpdateMessage(perBuyCap: number, perDayCap: number, issuedAt: string) {
  return [
    "Frame402 cap update",
    `perBuyCap=${perBuyCap}`,
    `perDayCap=${perDayCap}`,
    `issuedAt=${issuedAt}`,
  ].join("\n");
}
