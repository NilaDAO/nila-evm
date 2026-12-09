/**
 * Intercrop (executive decision 9 Dec 2026): a field held by a crop takes ONE shorter crop at a time, sown with it and
 * harvested before it, as its own token (its own crop agreement). Everything else as P2.
 */
const { expect } = require("chai");
const { ethers, upgrades } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const DAY = 86400;
const TITLE = 13;
const Z1 = 1n << 2n;
const Z2 = 1n << 3n;

describe("Intercrop — a second, shorter crop on a held field", function () {
  let ft, owner, oracle, union, farmer, leader, now;

  beforeEach(async () => {
    [owner, oracle, union, farmer, leader] = await ethers.getSigners();
    const lt = await (await ethers.getContractFactory("MockLandTitleLite")).deploy();
    await lt.set(TITLE, farmer.address, ethers.id("record"));
    const roles = await (await ethers.getContractFactory("MockRoles")).deploy();
    await roles.setLeader(union.address, leader.address, true);
    ft = await upgrades.deployProxy(await ethers.getContractFactory("FoodTokenUpgradeable"),
      ["ipfs://{id}", owner.address, oracle.address], { kind: "uups" });
    await ft.setLandTitleContract(await lt.getAddress());
    await ft.setRolesRegistry(await roles.getAddress());
    await ft.connect(union).createBatch(union.address, 5, 0, ethers.ZeroAddress, 0, 0, 0, 0, 0); // 1: sugarcane
    await ft.connect(union).createBatch(union.address, 6, 0, ethers.ZeroAddress, 0, 0, 0, 0, 0); // 2: groundnut
    await ft.connect(union).createBatch(union.address, 7, 0, ethers.ZeroAddress, 0, 0, 0, 0, 0); // 3: black gram
    now = await time.latest();
  });

  const mint = (batch, sos, harvest, mask = Z1) =>
    ft.connect(leader).mintForBatchMemberByLeader(union.address, batch, TITLE, harvest, 1000n, mask, 4047, 0, sos);
  const idOf = (crop, sos, mask = Z1) => ft.packTokenId(TITLE, crop * 1000, sos, 4047, mask);

  it("groundnut under sugarcane: its own token, the field busy for intercrops until its harvest", async () => {
    const s = now + 10 * DAY;
    await mint(1, s, s + 360 * DAY);
    await expect(mint(2, s, s + 110 * DAY)).to.emit(ft, "IntercropMinted");
    expect(await ft.intercropToken(await idOf(6, s))).to.equal(true);
    expect(await ft.intercropToken(await idOf(5, s))).to.equal(false);
    expect(await ft.fieldInterBusyUntil(TITLE, 2)).to.equal(s + 110 * DAY);
    expect(await ft.fieldBusyUntil(TITLE, 2)).to.equal(s + 360 * DAY);
    expect((await ft.getLandTitleTokens(TITLE)).length).to.equal(2);
  });

  it("refused: a second intercrop at the same time, one harvested after the crop, one with no harvest", async () => {
    const s = now + 10 * DAY;
    await mint(1, s, s + 360 * DAY);
    await mint(2, s, s + 110 * DAY);
    await expect(mint(3, s + DAY, s + 80 * DAY)).to.be.revertedWithCustomError(ft, "FieldAlreadyClaimed");
    // after the groundnut harvest the next intercrop may come
    await mint(3, s + 120 * DAY, s + 200 * DAY);
    await expect(mint(2, s + 210 * DAY, s + 400 * DAY)).to.be.revertedWithCustomError(ft, "FieldAlreadyClaimed");
    await expect(mint(2, s + 210 * DAY, 0)).to.be.revertedWithCustomError(ft, "FieldAlreadyClaimed");
  });

  it("refused: under a crop whose harvest is not known yet (held until the oracle reports)", async () => {
    const s = now + 10 * DAY;
    await mint(1, s, 0);
    await expect(mint(2, s, s + 110 * DAY)).to.be.revertedWithCustomError(ft, "FieldAlreadyClaimed");
  });

  it("refused: an intercrop over a held and a free field, or over the entire property", async () => {
    const s = now + 10 * DAY;
    await mint(1, s, s + 360 * DAY);
    await expect(mint(2, s, s + 110 * DAY, Z1 | Z2)).to.be.revertedWithCustomError(ft, "FieldAlreadyClaimed");
    await expect(mint(2, s, s + 110 * DAY, 1n)).to.be.revertedWithCustomError(ft, "FieldAlreadyClaimed");
  });

  it("a crop never starts under a standing intercrop, also when its own crop was burned", async () => {
    const s = now + 10 * DAY;
    await mint(1, s, s + 360 * DAY);
    await mint(2, s, s + 110 * DAY);
    await ft.connect(oracle).burnToken(await idOf(5, s));
    await expect(mint(1, s + 20 * DAY, s + 380 * DAY)).to.be.revertedWithCustomError(ft, "FieldAlreadyClaimed");
    // burning the intercrop frees its claim
    await ft.connect(oracle).burnToken(await idOf(6, s));
    await mint(1, s + 20 * DAY, s + 380 * DAY);
  });

  it("upgrades in place from the deployed P2 with the storage layout kept", async () => {
    const P2 = await ethers.getContractFactory("FoodTokenUpgradeableP2");
    const old = await upgrades.deployProxy(P2, ["ipfs://{id}", owner.address, oracle.address], { kind: "uups" });
    const up = await upgrades.upgradeProxy(await old.getAddress(), await ethers.getContractFactory("FoodTokenUpgradeable"));
    expect(await up.owner()).to.equal(owner.address);
  });
});
