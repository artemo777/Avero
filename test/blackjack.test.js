import test from "node:test";
import assert from "node:assert/strict";
import { blackjackCommand, blackjackValue, createBlackjackDeck } from "../src/bot/commands/blackjack.js";
import { createCommandMap } from "../src/bot/command-registry.js";
import { commands } from "../src/bot/commands/index.js";

test("blackjack scores aces as eleven or one without busting when possible", () => {
  assert.equal(blackjackValue([{ rank: "A" }, { rank: "9" }]), 20);
  assert.equal(blackjackValue([{ rank: "A" }, { rank: "9" }, { rank: "5" }]), 15);
  assert.equal(blackjackValue([{ rank: "A" }, { rank: "A" }, { rank: "9" }]), 21);
  assert.equal(blackjackValue([{ rank: "K" }, { rank: "Q" }, { rank: "2" }]), 22);
});

test("blackjack deck contains 52 unique standard cards", () => {
  const deck = createBlackjackDeck((max) => max - 1);
  assert.equal(deck.length, 52);
  assert.equal(new Set(deck.map((card) => card.rank + card.suit)).size, 52);
  assert.deepEqual(deck[0], { rank: "A", suit: "♠" });
});

test("/bj is registered once in the existing command registry", () => {
  assert.equal(blackjackCommand.data.name, "bj");
  const map = createCommandMap(commands);
  assert.equal(map.get("bj"), blackjackCommand);
});
