"use client";
import { useEffect, useState, type FormEvent } from "react";
import { ALLERGENS } from "@/lib/domain/vocab";
import { api } from "@/lib/ui/api";
import { ProfileFields, toProfile, type ProfileValues } from "./ProfileFields";

interface Profile {
  email: string | null;
  diet: string;
  allergens: string[];
  unknownAllergens: string[];
  city: string;
  address: string;
  budget: number | null;
  warnings: string[];
}

export function LogoutButton() {
  return (
    <button type="button" className="button ghost" onClick={async () => {
      await api("/api/auth/logout", "POST", {}).catch(() => {});
      window.location.assign("/");
    }}>Log out</button>
  );
}

export function ProfileForm() {
  const [profile, setProfile] = useState<Profile>();
  const [value, setValue] = useState<ProfileValues>();
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function show(p: Profile) {
    setProfile(p);
    setAddress(p.address);
    setValue({
      diet: p.diet, city: p.city, budget: p.budget === null ? "" : String(p.budget),
      allergens: p.allergens.filter((a) => (ALLERGENS as readonly string[]).includes(a)),
      other: p.unknownAllergens.join(", "),
    });
  }

  useEffect(() => {
    api<Profile>("/api/profile").then(show).catch((err: Error) => setError(err.message));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNote("");
    setError("");
    try {
      const next = toProfile(value!);
      // Sending an unchanged address with a new city would keep the old city's address.
      const changed = address.trim() !== profile!.address;
      show(await api<Profile>("/api/profile", "PATCH", { ...next, ...(changed ? { address: address.trim() } : {}) }));
      setNote("Saved.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!value || !profile) {
    return <div className="card narrow">{error ? <p className="alert" role="alert">{error}</p> : <p className="muted">Loading your profile…</p>}</div>;
  }
  return (
    <form className="card narrow" onSubmit={submit}>
      <h1>Your profile</h1>
      <p className="muted">{profile.email ?? "Demo account"}</p>
      {profile.warnings.map((w) => <p key={w} className="alert">{w}</p>)}
      <label className="field">
        <span>Delivery address</span>
        <input value={address} minLength={3} maxLength={300} required onChange={(e) => setAddress(e.target.value)} />
        <small>Delivery times are measured from the city centre.</small>
      </label>
      <ProfileFields value={value} onChange={setValue} />
      {error && <p className="alert" role="alert">{error}</p>}
      {note && <p className="ok" role="status">{note}</p>}
      <div className="actions">
        <button className="button primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        <LogoutButton />
      </div>
    </form>
  );
}
