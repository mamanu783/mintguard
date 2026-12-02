import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

/**
 * Deploys MintGuard, whose constructor creates the GuardedToken it controls. Defaults are the public testnet
 * demo accounts and demo values: a 5-minute delay, a one-day period and a 1,000,000-token cap per period.
 * Every officer needs a registered, possession-proven ML-DSA-87 key before the deploy.
 */
export default buildModule("MintGuardModule", (m) => {
  const officers = m.getParameter("officers", [
    "0x6f7DCcAc353b8Fe7a8d76F6008F3885071ffA933",
    "0xB091Bc07872C8635B3976193D406516eB5F45830",
    "0x9a7321B3b727036c8e91179AfAC530d07A630369",
  ]);
  const operator = m.getParameter("operator", "0x488Fb694f1DAcAc52042129Ba7A253AA7710BEa0");
  const delay = m.getParameter("delay", 300n);
  const periodLength = m.getParameter("periodLength", 86_400n);
  const periodCap = m.getParameter("periodCap", 1_000_000n * 10n ** 18n);

  const mintGuard = m.contract("MintGuard", [officers, operator, delay, periodLength, periodCap]);
  const token = m.contractAt("GuardedToken", m.staticCall(mintGuard, "token"));
  return { mintGuard, token };
});
