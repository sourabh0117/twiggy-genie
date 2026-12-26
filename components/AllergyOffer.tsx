"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/ui/api";
import { allergenName } from "./ProfileFields";

interface Offer {
  allergens: string[];
  unknown: string[];
}

/** A button, not a typed question: a typed "yes" could be read as confirming an order. */
export function AllergyOffer({ chatId, version, onSaved }: { chatId: string; version: string; onSaved: () => void }) {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [status, setStatus] = useState("");
  const [dismissed, setDismissed] = useState("");

  useEffect(() => {
    let stale = false;
    api<{ offer: Offer | null }>(`/api/chat/allergy?chatId=${chatId}`)
      .then((r) => { if (!stale) setOffer(r.offer); })
      .catch(() => {}); // The chat still holds the allergy; only the shortcut is missing.
    return () => { stale = true; };
  }, [chatId, version]);

  const names = offer ? [...offer.allergens.map(allergenName), ...offer.unknown].join(", ") : "";
  async function save() {
    try {
      await api("/api/chat/allergy", "POST", { chatId });
      setStatus(`Saved ${names} to your profile.`);
      setOffer(null);
      onSaved();
    } catch (err) {
      setStatus((err as Error).message);
    }
  }

  if (!offer || dismissed === names) return status ? <p className="muted" role="status">{status}</p> : null;
  return (
    <section className="offer" aria-label="Save allergy to profile">
      <p><strong>Save {names} allergy to your profile?</strong> Right now it is remembered for this chat only.</p>
      {offer.unknown.length > 0 && <p className="alert">Dishes are not labelled for {offer.unknown.join(", ")}, so saving it blocks every dish.</p>}
      <div className="actions">
        <button type="button" className="button primary" onClick={save}>Save to profile</button>
        <button type="button" className="button ghost" onClick={() => setDismissed(names)}>Not now</button>
      </div>
      {status && <p className="alert" role="alert">{status}</p>}
    </section>
  );
}
