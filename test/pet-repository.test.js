import test from "node:test";
import assert from "node:assert/strict";
import { adoptPet, feedPet, PET_ITEMS, PET_SPECIES, playWithPet, restPet } from "../src/db/pet-repository.js";

test("pet catalog contains 24 unique species and accessory IDs", () => {
  assert.equal(PET_SPECIES.length, 24);
  assert.equal(new Set(PET_SPECIES.map((entry) => entry.id)).size, 24);
  const ids = PET_ITEMS.map((entry) => entry.id);
  assert.equal(ids.length, new Set(ids).size);
});

test("adoption validates species and sanitizes names that could ping everyone", async () => {
  let saved;
  const prisma = { pet: { create: async ({ data }) => { saved = data; return data; } } };
  const pet = await adoptPet(prisma, "guild", "user", "dragon", "  Buddy @everyone  ");
  assert.equal(pet.name, "Buddy ＠everyone");
  assert.equal(saved.guildId, "__avero_global__");
  await assert.rejects(() => adoptPet(prisma, "guild", "user", "unknown", "Buddy"), /available companion species/);
  await assert.rejects(() => adoptPet(prisma, "guild", "user", "cat", "x"), /2–18/);
});

test("feeding applies a cooldown and awards XP without allowing duplicate actions", async () => {
  const now = new Date("2026-12-15T12:00:00.000Z");
  const pet = { id:"pet-1",guildId:"__avero_global__",userId:"user",species:"dog",name:"Buddy",level:1,xp:0,hunger:50,happiness:70,energy:80,equippedItems:[],lastNeedsUpdateAt:now,lastFedAt:null,lastPlayedAt:null };
  let saved={...pet};
  const tx={pet:{findUnique:async()=>({...saved}),updateMany:async({data})=>{saved={...saved,...data};return{count:1};}}};
  const prisma={$transaction:async(callback)=>callback(tx)};
  const result=await feedPet(prisma,"guild","user",now);
  assert.equal(result.ok,true);assert.equal(result.xpGained,12);assert.equal(result.pet.hunger,85);assert.equal(saved.lastFedAt.getTime(),now.getTime());
});

test("playing refuses when the pet is tired", async () => {
  const now=new Date("2026-12-15T12:00:00.000Z");
  const pet={id:"pet-2",species:"cat",name:"Miso",level:1,xp:0,hunger:80,happiness:50,energy:10,lastNeedsUpdateAt:now,lastFedAt:null,lastPlayedAt:null};
  const prisma={$transaction:async(callback)=>callback({pet:{findUnique:async()=>pet}})};
  const result=await playWithPet(prisma,"guild","user",now);
  assert.equal(result.ok,false);assert.equal(result.reason,"tired");
});

test("rest restores energy and happiness", async () => {
  const now=new Date("2026-12-15T12:00:00.000Z");
  const pet={id:"pet-3",species:"dog",name:"Buddy",energy:40,happiness:50,lastNeedsUpdateAt:now};
  let saved;
  const prisma={$transaction:async(callback)=>callback({pet:{findUnique:async()=>pet,update:async({data})=>(saved=data,{...pet,...data})}})};
  const result=await restPet(prisma,"guild","user",now);
  assert.equal(result.ok,true);assert.equal(saved.energy,68);assert.equal(saved.happiness,54);
});
