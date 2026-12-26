"use client";
/** "Your usual", shown only to someone who has ordered before and has nothing in the cart. */
import { useEffect, useState } from "react";
import { api } from "@/lib/ui/api";

interface Past { restaurant_name: string; items: { name: string; quantity: number }[]; total: number }

export function Usual({ version, hidden, disabled, onRepeat }: { version: string; hidden: boolean; disabled: boolean; onRepeat: () => void }) {
  const [usual, setUsual] = useState<Past | null>(null);
  useEffect(() => {
    let stop = false;
    void api<{ usual: Past | null }>("/api/chat/usual").then((body) => { if (!stop) setUsual(body.usual); }, () => {});
    return () => { stop = true; };
  }, [version]);
  if (!usual || hidden) return null;
  const items = usual.items.map((i) => `${i.quantity}× ${i.name}`).join(", ");
  return (
    <button type="button" className="usual" disabled={disabled} onClick={onRepeat}>
      <b>↻ Your usual · ₹{usual.total}</b>
      <span>{items} · {usual.restaurant_name}</span>
    </button>
  );
}
