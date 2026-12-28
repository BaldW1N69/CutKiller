import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { expect, it } from "vitest";
import { RULES } from "../src/index";

const root = resolve(import.meta.dirname, "../../..");

/** The README said 26 rules when there were 53, and sent its readers to pages that did not exist. */
it.each(["README.md", "README.fr.md", "docs/index.md", "docs/agents.md"])("%s says what is true", (file) => {
  const text = readFileSync(resolve(root, file), "utf8");
  const counts = [...text.matchAll(/(\d+) (?:measurable |quality )?(?:rules|règles)/g)].map((m) =>
    Number(m[1]),
  );
  expect(counts.length).toBeGreaterThan(0);
  for (const n of counts) expect(n).toBe(RULES.length);
  for (const [, link = ""] of text.matchAll(/(?:\]\(|src=")([^)"#:]+)(?:#[^)"]*)?[)"]/g))
    expect(existsSync(resolve(root, dirname(file), link)), link).toBe(true);
});
