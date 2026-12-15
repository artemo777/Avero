import test from "node:test";
import assert from "node:assert/strict";
import { renderPetCard } from "../averoui/pet-art.js";

test("pet artwork renderer returns a PNG for dog and cat companions", async () => {
  for (const species of ["dog", "cat"]) {
    const image = await renderPetCard({
      species, name: "Miso", level: 2, xp: 30, hunger: 80, happiness: 70, energy: 90,
      equippedItems: [{ slot: "head", itemId: "star_crown" }, { slot: "neck", itemId: "rose_bow" }]
    });
    assert.equal(image.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  }
});
