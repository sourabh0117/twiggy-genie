"use client";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/ui/api";
import { emptyProfile, ProfileFields, toProfile } from "./ProfileFields";

export function DemoForm() {
  const [value, setValue] = useState(emptyProfile);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/demo", "POST", toProfile(value));
      window.location.assign("/chat");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>Try the demo</h2>
      <p className="muted">A fresh throwaway account. No email needed.</p>
      <ProfileFields value={value} onChange={setValue} />
      {error && <p className="alert" role="alert">{error}</p>}
      <button className="button primary" disabled={busy}>{busy ? "Setting your table…" : "Try demo"}</button>
    </form>
  );
}
