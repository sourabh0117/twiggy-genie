"use client";
import { ALLERGENS, CITIES, DIETS } from "@/lib/domain/vocab";

export interface ProfileValues {
  diet: string;
  city: string;
  allergens: string[];
  other: string;
  budget: string;
}

export const emptyProfile: ProfileValues = { diet: "veg", city: "Bengaluru", allergens: [], other: "", budget: "500" };

const DIET_NAMES: Record<string, string> = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Non-veg" };
export const allergenName = (a: string) => a.replace("_", " ");

/** What the API takes. */
export const toProfile = (v: ProfileValues) => ({
  diet: v.diet,
  city: v.city,
  allergens: [...v.allergens, ...v.other.split(",").map((s) => s.trim()).filter(Boolean)],
  budget: v.budget.trim() === "" ? null : Number(v.budget),
});

export function ProfileFields({ value, onChange }: { value: ProfileValues; onChange: (next: ProfileValues) => void }) {
  const set = (patch: Partial<ProfileValues>) => onChange({ ...value, ...patch });
  const toggle = (a: string) =>
    set({ allergens: value.allergens.includes(a) ? value.allergens.filter((x) => x !== a) : [...value.allergens, a] });
  return (
    <>
      <div className="row">
        <label className="field">
          <span>City</span>
          <select value={value.city} onChange={(e) => set({ city: e.target.value })}>
            {Object.keys(CITIES).map((c) => <option key={c}>{c}</option>)}
            {!(value.city in CITIES) && <option>{value.city}</option>}
          </select>
        </label>
        <label className="field">
          <span>Diet</span>
          <select value={value.diet} onChange={(e) => set({ diet: e.target.value })}>
            {DIETS.map((d) => <option key={d} value={d}>{DIET_NAMES[d]}</option>)}
            {!(DIETS as readonly string[]).includes(value.diet) && <option>{value.diet}</option>}
          </select>
        </label>
        <label className="field">
          <span>Budget per order (₹)</span>
          <input type="number" min="0" max="1000000" inputMode="numeric" value={value.budget} placeholder="No limit"
            onChange={(e) => set({ budget: e.target.value })} />
        </label>
      </div>
      <fieldset className="field">
        <legend>Allergies</legend>
        <div className="chips">
          {ALLERGENS.map((a) => (
            <label key={a} className="chip-check">
              <input type="checkbox" checked={value.allergens.includes(a)} onChange={() => toggle(a)} />
              <span>{allergenName(a)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="field">
        <span>Other allergies (comma separated)</span>
        <input value={value.other} maxLength={200} onChange={(e) => set({ other: e.target.value })} />
        <small>Dishes are only labelled for the seven above. With any other allergy we block every dish.</small>
      </label>
    </>
  );
}
