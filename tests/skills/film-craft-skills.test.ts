import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const skillsRoot = path.join(repoRoot, "skills");
const names = ["animation-craft", "anti-slop", "creative-directions", "film-storytelling"];
const read = (...parts: string[]) => readFileSync(path.join(...parts), "utf8");
const filesOf = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? filesOf(full) : [full];
  });

describe("film craft skills", () => {
  test("the folder and the plugin list the same skills", () => {
    expect(readdirSync(skillsRoot).filter((n) => !n.startsWith(".")).sort()).toEqual(names);
    const marketplace = JSON.parse(read(repoRoot, ".claude-plugin/marketplace.json"));
    const plugin = marketplace.plugins.find((p: { name: string }) => p.name === "film-craft");
    // Only the skills folder is copied on install, not the whole repository.
    expect(plugin.source).toBe("./skills");
    expect(plugin.skills.map((s: string) => s.replace("./", "")).sort()).toEqual(names);
  });

  for (const name of names) {
    test(`${name} is a valid, self-contained skill`, () => {
      const skill = read(skillsRoot, name, "SKILL.md");
      const front = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(skill);
      expect(front?.[1]).toBe(name);
      // The agent skills format allows 1024 characters; an unquoted ": " would break the YAML.
      expect(front![2]!.length).toBeLessThanOrEqual(1024);
      expect(front![2]).not.toContain(": ");
      for (const file of filesOf(path.join(skillsRoot, name)).filter((f) => f.endsWith(".md"))) {
        const text = readFileSync(file, "utf8");
        expect(text).not.toMatch(/\/Users\/|\/home\//);
        for (const [, ref] of text.matchAll(/`((?:references|scripts|cards)\/[\w./-]+)`/g))
          expect(existsSync(path.join(skillsRoot, name, ref!)), `${file}: ${ref}`).toBe(true);
      }
    });
  }

  for (const [name, sources, mark] of [
    ["animation-craft", "sources.md", /\[(\d+)\]/g],
    ["film-storytelling", "evidence.md", /\[([A-E]\d+)\]/g],
    ["creative-directions", "evidence.md", /\[(S\d+)\]/g],
  ] as const)
    test(`${name}: each source number leads to a source`, () => {
      const dir = path.join(skillsRoot, name);
      const listed = new Set([...read(dir, "references", sources).matchAll(/^- \[(\w+)\]/gm)].map((m) => m[1]));
      const cited = filesOf(dir).filter((f) => f.endsWith(".md")).flatMap((f) => [...readFileSync(f, "utf8").matchAll(mark)].map((m) => m[1]));
      expect(cited.length).toBeGreaterThan(20);
      expect(cited.filter((id) => !listed.has(id))).toEqual([]);
    });
});

describe("draw.mjs", () => {
  const script = path.join(skillsRoot, "creative-directions/scripts/draw.mjs");
  const draw = (args: string[], cwd = repoRoot) => {
    const run = Bun.spawnSync(["node", script, ...args], { cwd });
    return { code: run.exitCode, out: run.stdout.toString(), err: run.stderr.toString() };
  };

  test("deals hands without a card twice", () => {
    const { code, out } = draw(["--hands", "10", "--decks", "eyes,rule"]);
    expect(code).toBe(0);
    const cards = out.split("\n").filter((l) => /^(eyes|rule) /.test(l));
    expect(cards).toHaveLength(20);
    expect(new Set(cards).size).toBe(20);
  });

  test("draws from the person's own cards", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "demohunter-cards-"));
    try {
      await writeFile(path.join(dir, "my-cards.txt"), "# mine\r\nthe smell of the shed\r\n");
      expect(draw(["--decks", "mine"], dir).out.trim()).toBe("mine       the smell of the shed");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("explains a wrong option", () => {
    expect(draw(["--decks", "nope"])).toMatchObject({ code: 1, err: expect.stringContaining('No deck "nope"') });
    expect(draw(["--hands", "0"]).code).toBe(1);
    expect(draw(["--hands"]).code).toBe(1);
  });
});
