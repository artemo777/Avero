import test from "node:test";
import assert from "node:assert/strict";
import { getGuildSettings, updateGuildSettings, warmGuildSettingsCache } from "../src/db/guild-settings-repository.js";
import { getDailyRewardForMember, getRolePerk } from "../src/bot/role-perks.js";

function fakePrisma() {
  let record = null;
  let upsertCalls = 0;
  let findCalls = 0;
  return {
    get upsertCalls() { return upsertCalls; },
    get findCalls() { return findCalls; },
    guildSettings: {
      async findUnique() {
        findCalls += 1;
        return record ? { ...record } : null;
      },
      async upsert({ create }) {
        upsertCalls += 1;
        if (!record) record = { ...create };
        return { ...record };
      },
      async update({ data }) {
        record = { ...record, ...data };
        return { ...record };
      }
    }
  };
}

test("guild settings reads are coalesced and briefly cached per Prisma client", async () => {
  const prisma = fakePrisma();
  const first = await getGuildSettings(prisma, "12345678901234567");
  const second = await getGuildSettings(prisma, "12345678901234567");
  assert.deepEqual(second, first);
  assert.equal(prisma.findCalls, 1);
  assert.equal(prisma.upsertCalls, 1);
});

test("guild settings warm-up loads each unique server once", async () => {
  const prisma = fakePrisma();
  const warmed = await warmGuildSettingsCache(prisma, [
    "12345678901234567", "12345678901234567", "12345678901234568"
  ]);
  assert.equal(warmed, 2);
  assert.equal(prisma.findCalls, 2);
  await getGuildSettings(prisma, "12345678901234567");
  assert.equal(prisma.findCalls, 2);
});

test("guild settings are created with safe defaults and remain server-scoped", async () => {
  const prisma = fakePrisma();
  const settings = await getGuildSettings(prisma, "12345678901234567");
  assert.equal(settings.gamesEnabled, true);
  assert.equal(settings.currencyEnabled, true);
  assert.equal(settings.dailyReward, 100);
  assert.equal(settings.workMinReward, 60);
  assert.equal(settings.workMaxReward, 120);
  assert.deepEqual(settings.roleBonusRules, []);
  await assert.rejects(getGuildSettings(prisma, "not-a-guild"), /valid Discord server ID/);
});

test("guild settings validate updates and keep work reward bounds ordered", async () => {
  const prisma = fakePrisma();
  await getGuildSettings(prisma, "12345678901234567");
  const saved = await updateGuildSettings(prisma, "12345678901234567", {
    gamesEnabled: false, dailyReward: 125, workMinReward: 70, workMaxReward: 140
  });
  assert.equal(saved.gamesEnabled, false);
  assert.equal(saved.dailyReward, 125);
  await assert.rejects(
    updateGuildSettings(prisma, "12345678901234567", { workMinReward: 200 }),
    /cannot exceed/
  );
  await assert.rejects(
    updateGuildSettings(prisma, "12345678901234567", { unknownSetting: true }),
    /Unsupported guild setting/
  );
  await assert.rejects(
    updateGuildSettings(prisma, "12345678901234567", { dailyReward: 0 }),
    /between 1 and 100000/
  );
});

test("Funder, Booster and Voter perks use one highest-priority role", () => {
  const settings = { funderRoleId: "funder", boosterRoleId: "booster", voterRoleId: "voter" };
  const member = { roles: ["booster", "voter", "funder"] };
  assert.deepEqual(getRolePerk(settings, member), {
    id: "funder", label: "Funder", dailyBonus: 15, gemBonus: 0, coins: 15, gems: 0, flair: "✦ Funder"
  });
  assert.equal(getRolePerk(settings, { roles: ["booster", "voter"] }).dailyBonus, 10);
  assert.equal(getRolePerk(settings, { roles: ["voter"] }).id, "voter");
  assert.equal(getRolePerk(settings, { roles: [] }).dailyBonus, 0);
});

test("daily role bonus is added once and does not stack", () => {
  const result = getDailyRewardForMember(100, {
    funderRoleId: "funder", boosterRoleId: "booster"
  }, { roles: ["funder", "booster"] });
  assert.equal(result.amount, 115);
  assert.equal(result.perk.id, "funder");
  assert.equal(result.gemBonus, 0);
  assert.throws(() => getDailyRewardForMember(0, {}, { roles: [] }), /positive safe integer/);
});

test("role and user reward rules can configure higher reputation vote limits", async () => {
  const prisma = fakePrisma();
  await getGuildSettings(prisma, "12345678901234567");
  const saved = await updateGuildSettings(prisma, "12345678901234567", {
    roleBonusRules: [
      { roleId: "12345678901234568", coins: 0, gems: 0, voteLimit: 8 },
      { userId: "12345678901234569", coins: 0, gems: 0, voteLimit: 12 }
    ]
  });
  assert.equal(saved.roleBonusRules[0].voteLimit, 8);
  assert.equal(saved.roleBonusRules[1].voteLimit, 12);
  await assert.rejects(updateGuildSettings(prisma, "12345678901234567", {
    roleBonusRules: [{ userId: "12345678901234569", coins: 0, gems: 0, voteLimit: 2 }]
  }), /between 3 and 50/);
});

test("custom role bonuses support any role and both currencies without stacking", async () => {
  const prisma = fakePrisma();
  await getGuildSettings(prisma, "12345678901234567");
  const saved = await updateGuildSettings(prisma, "12345678901234567", {
    roleBonusRules: [{ roleId: "12345678901234568", coins: 25, gems: 2 }]
  });
  const perk = getDailyRewardForMember(100, saved, { roles: ["12345678901234568"] });
  assert.equal(perk.amount, 125);
  assert.equal(perk.gemBonus, 2);
  assert.equal(perk.perk.id, "custom:12345678901234568");
  await assert.rejects(updateGuildSettings(prisma, "12345678901234567", {
    roleBonusRules: [{ roleId: "invalid", coins: 1, gems: 0 }]
  }), /unique valid Discord role or user ID/);
  await assert.rejects(updateGuildSettings(prisma, "12345678901234567", {
    roleBonusRules: [{ roleId: "12345678901234568", coins: 0, gems: 0 }]
  }), /must award coins, gems, or set a reputation vote limit/);
});


test("server intro settings validate copy and safe HTTPS link buttons", async () => {
  const prisma = fakePrisma();
  await getGuildSettings(prisma, "12345678901234567");
  const saved = await updateGuildSettings(prisma, "12345678901234567", {
    introSettings: {
      title: "Welcome to our server",
      description: "Start with /games and /daily.",
      buttons: [{ label: "Community", url: "https://example.com/community" }]
    }
  });
  assert.equal(saved.introSettings.title, "Welcome to our server");
  assert.equal(saved.introSettings.buttons[0].url, "https://example.com/community");
  await assert.rejects(updateGuildSettings(prisma, "12345678901234567", {
    introSettings: { title: "Bad link", description: "Nope", buttons: [{ label: "Click", url: "javascript:alert(1)" }] }
  }), /HTTPS/);
  await assert.rejects(updateGuildSettings(prisma, "12345678901234567", {
    introSettings: { title: "Too many", description: "Nope", buttons: [
      { label: "One", url: "https://example.com/1" },
      { label: "Two", url: "https://example.com/2" },
      { label: "Three", url: "https://example.com/3" }
    ] }
  }), /up to two/);
});
