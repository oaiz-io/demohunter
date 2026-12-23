#!/usr/bin/env node
// Draw cards at random. A language model that is asked for "something random" gives something typical; this does not.
import { randomInt } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const cardsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../cards");
const ownFile = "my-cards.txt";
const help = `Draw cards for creative directions.

  node draw.mjs                       one hand: a card from four random decks
  node draw.mjs --hands 3             three hands; no card comes twice
  node draw.mjs --decks eyes,rule     only these decks
  node draw.mjs --size 2              cards in a hand (without --decks)
  node draw.mjs --list                the decks

Your own cards: a file ${ownFile} in the folder where you run this, one card a line. It becomes the deck "mine".`;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function read(file, byWord) {
  const text = readFileSync(file, "utf8");
  return (byWord ? text.split(/\s+/) : text.split(/\r?\n/)).map((s) => s.trim()).filter((s) => s && !s.startsWith("#"));
}

const decks = new Map();
for (const file of readdirSync(cardsDir).filter((f) => f.endsWith(".txt")).sort()) {
  const name = path.basename(file, ".txt");
  decks.set(name, read(path.join(cardsDir, file), name === "word"));
}
if (existsSync(ownFile)) {
  const own = read(ownFile, false);
  if (own.length) decks.set("mine", own);
}

const options = { hands: 1, size: 4, decks: undefined };
const args = process.argv.slice(2);
while (args.length) {
  const flag = args.shift();
  if (flag === "--help" || flag === "-h") {
    console.log(help);
    process.exit(0);
  }
  if (flag === "--list") {
    for (const [name, cards] of decks) console.log(`${name.padEnd(10)} ${cards.length} cards, for example: ${cards[0]}`);
    process.exit(0);
  }
  const value = args.shift();
  if (value === undefined) fail(`${flag} needs a value.\n\n${help}`);
  if (flag === "--decks") {
    options.decks = [...new Set(value.split(",").map((s) => s.trim()).filter(Boolean))];
    if (!options.decks.length) fail("--decks needs at least one deck.");
    for (const name of options.decks) if (!decks.has(name)) fail(`No deck "${name}". Decks: ${[...decks.keys()].join(", ")}`);
  } else if (flag === "--hands" || flag === "--size") {
    const number = Number(value);
    if (!Number.isInteger(number) || number < 1 || number > 20) fail(`${flag} needs a whole number from 1 to 20.`);
    options[flag.slice(2)] = number;
  } else fail(`Unknown option ${flag}.\n\n${help}`);
}

/** Take one item out of the list, at random. */
const take = (list) => list.splice(randomInt(list.length), 1)[0];
const left = new Map([...decks].map(([name, cards]) => [name, [...cards]]));

for (let hand = 1; hand <= options.hands; hand++) {
  const names = [...(options.decks ?? decks.keys())];
  const chosen = options.decks ? names : Array.from({ length: Math.min(options.size, names.length) }, () => take(names));
  if (options.hands > 1) console.log(`${hand > 1 ? "\n" : ""}Hand ${hand}`);
  for (const name of chosen) {
    if (!left.get(name).length) left.set(name, [...decks.get(name)]);
    console.log(`${name.padEnd(10)} ${take(left.get(name))}`);
  }
}
