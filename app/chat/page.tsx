import Link from "next/link";
import { redirect } from "next/navigation";
import { Brand } from "@/components/Brand";
import { Chat } from "@/components/Chat";
import { pageUserId } from "@/lib/http/page-session";

export default async function ChatPage() {
  if ((await pageUserId()) === null) redirect("/");
  return (
    <div className="app">
      <header className="top">
        <Brand />
        <nav><Link href="/profile">Profile</Link></nav>
      </header>
      <Chat />
    </div>
  );
}
