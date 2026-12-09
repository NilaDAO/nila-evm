// Upgrade FoodTokenUpgradeable — intercrop (9 Dec 2026, executive decision, plan 056): a field held by a crop with a
// known harvest takes one shorter crop at a time as its own token (fieldInterBusyUntil, intercropToken,
// IntercropMinted). Appends storage only; no reinitializer, no field or token migration.
//
// MAINNET ONLY WITH AN EXECUTIVE GO. Claude Code never runs this on mainnet.
// Run (Ledger owner): npx hardhat run scripts/do_upgrade_foodtoken_intercrop.js --network polygon-ledger
// Dry run (validate only, no tx): DRY_RUN=1 npx hardhat run scripts/do_upgrade_foodtoken_intercrop.js --network polygon

const { ethers, upgrades } = require("hardhat");

const FOODTOKEN_PROXY = "0x27D83C98666AD0e5dA79e5FEE24133557Bd8D2e8";
const IMPL_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";

async function implOf(proxy) {
  const raw = await ethers.provider.getStorage(proxy, IMPL_SLOT);
  return ethers.getAddress("0x" + raw.slice(26));
}

async function main() {
  const dry = process.env.DRY_RUN === "1";
  const ft = await ethers.getContractAt("FoodTokenUpgradeable", FOODTOKEN_PROXY);
  console.log(`Block  : ${await ethers.provider.getBlockNumber()}`);
  const proxyOwner = await ft.owner();
  console.log(`Owner  : ${proxyOwner}`);
  // A dry run reads only: no signer needed (the plain polygon network has none).
  const [owner] = dry ? [null] : await ethers.getSigners();
  if (!dry) {
    console.log(`Signer : ${await owner.getAddress()}`);
    if (proxyOwner.toLowerCase() !== (await owner.getAddress()).toLowerCase()) {
      throw new Error(`Signer is NOT the proxy owner. Owner: ${proxyOwner}`);
    }
  }
  console.log(`Impl BEFORE (chain): ${await implOf(FOODTOKEN_PROXY)}`);
  const F = await ethers.getContractFactory("FoodTokenUpgradeable", ...(owner ? [owner] : []));
  await upgrades.validateUpgrade(FOODTOKEN_PROXY, F, { kind: "uups" });
  console.log("validateUpgrade ✅ (intercrop storage appended)");
  if (dry) { console.log("DRY_RUN: no tx sent."); return; }

  await upgrades.upgradeProxy(FOODTOKEN_PROXY, F, { kind: "uups", redeployImplementation: "always" });
  console.log(`Impl AFTER  (chain): ${await implOf(FOODTOKEN_PROXY)}`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
