import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import intents from "../../data/intents.json";

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []);

describe("evals are not gamed", () => {
  it("no prompt or code contains the text of an eval intent", () => {
    const source = ["app", "components", "lib", "evals"].flatMap(files).map((f) => readFileSync(f, "utf8").toLowerCase()).join("\n");
    expect(intents.map((i) => i.text.toLowerCase()).filter((text) => source.includes(text))).toEqual([]);
  });
});
