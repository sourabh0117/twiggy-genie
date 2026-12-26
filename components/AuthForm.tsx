"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/ui/api";
import { emptyProfile, ProfileFields, toProfile } from "./ProfileFields";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const signup = mode === "signup";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [address, setAddress] = useState("");
  const [profile, setProfile] = useState(emptyProfile);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = signup
        ? { email, password, ...toProfile(profile), ...(address.trim() ? { address: address.trim() } : {}) }
        : { email, password };
      await api(`/api/auth/${mode}`, "POST", body);
      window.location.assign("/chat");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="card narrow" onSubmit={submit}>
      <h1>{signup ? "Create your account" : "Welcome back"}</h1>
      <label className="field">
        <span>Email</span>
        <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className="field">
        <span>Password</span>
        <input type="password" required minLength={signup ? 8 : 1} maxLength={128}
          autoComplete={signup ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
        {signup && <small>At least 8 characters.</small>}
      </label>
      {signup && (
        <>
          <label className="field">
            <span>Delivery address</span>
            <input value={address} minLength={3} maxLength={300} autoComplete="street-address"
              placeholder={`${profile.city} city centre`} onChange={(e) => setAddress(e.target.value)} />
          </label>
          <ProfileFields value={profile} onChange={setProfile} />
        </>
      )}
      {error && <p className="alert" role="alert">{error}</p>}
      <button className="button primary" disabled={busy}>{busy ? "One moment…" : signup ? "Sign up" : "Log in"}</button>
      <p className="muted">
        {signup ? <>Have an account? <Link href="/login">Log in</Link></> : <>New here? <Link href="/signup">Sign up</Link></>}
      </p>
    </form>
  );
}
