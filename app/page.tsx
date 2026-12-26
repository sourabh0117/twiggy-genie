import Link from "next/link";
import { Brand } from "@/components/Brand";
import { DemoForm } from "@/components/DemoForm";
import { pageUserId } from "@/lib/http/page-session";

export default async function Home() {
  const signedIn = (await pageUserId()) !== null;
  return (
    <>
      <header className="top">
        <Brand />
        <nav>
          {signedIn ? <Link href="/chat">Open chat</Link> : <><Link href="/login">Log in</Link><Link href="/signup">Sign up</Link></>}
        </nav>
      </header>
      <main className="landing">
        <section>
          <h1>Say what you’re craving.<br /><em>Genie orders it.</em></h1>
          <p className="lead">Ask in English or Hinglish. Your diet and allergies are checked in code on every dish, and nothing is ordered until you say yes.</p>
          <p className="quote">“order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I’m vegetarian”</p>
          <p className="muted">6 cities · 120 restaurants · demo data, no real food or money</p>
        </section>
        <DemoForm />
      </main>
    </>
  );
}
