"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/ui/api";

export interface Cart {
  warning: string | null;
  restaurant: { name: string } | null;
  items: { dish_id: string; name: string; quantity: number; line_total: number; blocked: string[] }[];
  total: number;
  budget: number | null;
  over_budget_by: number;
  eta_minutes: number | null;
}

/** The real cart, read from the server. The panel and the dish cards share it. `version` forces a fresh read. */
export function useCart(version: string) {
  const [cart, setCart] = useState<Cart>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let stale = false;
    api<Cart>("/api/cart")
      .then((c) => { if (!stale) { setCart(c); setError(""); } })
      .catch((err: Error) => { if (!stale) setError(err.message); });
    return () => { stale = true; };
  }, [version, retry]);

  return { cart, error, retry: () => setRetry((n) => n + 1) };
}
