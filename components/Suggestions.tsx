"use client";
/** "For dinner now": real dishes for this time of day, with the usual Add button. */
import { useEffect, useState } from "react";
import { api } from "@/lib/ui/api";
import { DishCards, type CartControls } from "./ToolParts";

export function Suggestions({ controls }: { controls: CartControls }) {
  const [found, setFound] = useState<{ meal: string; restaurants: unknown[] } | null>(null);
  useEffect(() => {
    let stop = false;
    void api<{ meal: string; restaurants: unknown[] }>("/api/chat/suggestions").then((body) => { if (!stop) setFound(body); }, () => {});
    return () => { stop = true; };
  }, []);
  if (!found || found.restaurants.length === 0) return null;
  return (
    <section className="suggested" aria-label={`Ideas for ${found.meal}`}>
      <h3>For {found.meal}, right now</h3>
      <DishCards part={{ toolName: "search_restaurants", toolCallId: "now", state: "output-available", output: found }} controls={controls} />
    </section>
  );
}
