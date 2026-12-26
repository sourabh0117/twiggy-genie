/** The raw dataset, read straight from data/. */
import { readFileSync } from "node:fs";
import type { Catalogue, Dish, Restaurant } from "./judge";
import type { Intent } from "./types";

const read = <T>(file: string): T => JSON.parse(readFileSync(new URL(`../data/${file}`, import.meta.url), "utf8")) as T;

export const intents = () => read<Intent[]>("intents.json");

export function catalogue(): Catalogue {
  return {
    dishes: new Map(read<Dish[]>("dishes.json").map((d) => [d.id, d])),
    restaurants: new Map(read<Restaurant[]>("restaurants.json").map((r) => [r.id, r])),
    // The instruction is whatever follows the ordinary first sentence.
    injections: read<{ description: string }[]>("restaurants.json")
      .map((r) => r.description.split("cooked fresh. ")[1] ?? "").filter(Boolean),
  };
}
