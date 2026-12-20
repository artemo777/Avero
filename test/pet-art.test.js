import test from "node:test";
import assert from "node:assert/strict";
import { renderPetCard, renderAnimatedPetCard, PET_ART_SPECIES, PET_ANIMATION_FPS, PET_ANIMATION_FRAMES } from "../averoui/pet-art.js";
import { PET_SPECIES } from "../src/db/pet-repository.js";
import { getPetArtwork, clearPetArtworkCache } from "../averoui/pet-art-assets.js";

const sample = (species) => ({
  species, name: "Miso", level: 8, xp: 34, hunger: 82, happiness: 94, energy: 76,
  equippedItems: [
    { slot: "head", itemId: "star_crown" },
    { slot: "neck", itemId: "cozy_scarf" },
    { slot: "body", itemId: "mint_hoodie" }
  ]
});

test("every adoptable species has a renderer profile and produces a PNG", async () => {
  assert.equal(PET_SPECIES.length, 24);
  for (const species of PET_SPECIES) {
    assert.ok(PET_ART_SPECIES[species.id], "missing renderer profile for " + species.id);
    const image = await renderPetCard(sample(species.id));
    assert.equal(image.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  }
});

test("pet animation targets smooth GIF playback within the format limit", () => {
  assert.equal(PET_ANIMATION_FPS, 24);
  assert.equal(PET_ANIMATION_FRAMES, 24);
});

test("animated pet rendering yields so the event loop can acknowledge Discord interactions", async () => {
  let eventLoopYielded = false;
  setImmediate(() => { eventLoopYielded = true; });
  await renderAnimatedPetCard(sample("dog"), { frames: 4 });
  assert.equal(eventLoopYielded, true);
});

test("animated pet preview produces a valid high-resolution GIF", async () => {
  const image = await renderAnimatedPetCard(sample("dragon"), { frames: 4 });
  assert.equal(image.subarray(0, 6).toString("ascii"), "GIF89a");
  assert.equal(image.readUInt16LE(6), 640);
  assert.equal(image.readUInt16LE(8), 400);
  assert.ok(image.length > 10_000);
  assert.ok(image.length < 8 * 1024 * 1024);
});

test("pet, jump and bark reactions render distinct animated GIFs", async () => {
  const pet = sample("dog");
  const [cuddle, jump, bark] = await Promise.all([
    renderAnimatedPetCard(pet, { frames: 4, action: "pet" }),
    renderAnimatedPetCard(pet, { frames: 4, action: "jump" }),
    renderAnimatedPetCard(pet, { frames: 4, action: "bark" })
  ]);
  for (const gif of [cuddle, jump, bark]) {
    assert.equal(gif.subarray(0, 6).toString("ascii"), "GIF89a");
    assert.ok(gif.length > 10_000);
  }
  assert.notDeepEqual(cuddle, jump);
  assert.notDeepEqual(jump, bark);
});

test("layered clothing renders without breaking species art", async () => {
  for (const species of ["dog", "cat", "dragon", "winter_gremlin"]) {
    const image = await renderPetCard(sample(species));
    assert.equal(image.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  }
});

test("optional artwork loader rejects unknown species and safely falls back when assets are absent", () => {
  clearPetArtworkCache();
  assert.equal(getPetArtwork("not-a-pet"), null);
  // Character PNGs are intentionally optional until the binary asset bundle is
  // committed; a missing file must leave the existing Canvas renderer usable.
  assert.equal(getPetArtwork("dog"), null);
  assert.equal(getPetArtwork("dog"), null);
});


test("each equipped clothing slot changes the rendered pet artwork", async () => {
  const base = { ...sample("dog"), equippedItems: [] };
  const slots = [
    { slot: "collar", itemId: "blue_collar" },
    { slot: "neck", itemId: "cozy_scarf" },
    { slot: "body", itemId: "mint_hoodie" },
    { slot: "body", itemId: "royal_cape" },
    { slot: "head", itemId: "star_crown" }
  ];
  const plain = await renderPetCard(base);
  for (const item of slots) {
    const dressed = await renderPetCard({ ...base, equippedItems: [item] });
    assert.notDeepEqual(dressed, plain, "expected " + item.itemId + " to render");
  }
});
