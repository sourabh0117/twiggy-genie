import Link from "next/link";
import { redirect } from "next/navigation";
import { Brand } from "@/components/Brand";
import { ProfileForm } from "@/components/ProfileForm";
import { pageUserId } from "@/lib/http/page-session";

export default async function ProfilePage() {
  if ((await pageUserId()) === null) redirect("/login");
  return (
    <>
      <header className="top">
        <Brand />
        <nav><Link href="/chat">Back to chat</Link></nav>
      </header>
      <main><ProfileForm /></main>
    </>
  );
}
