import { AuthForm } from "@/components/AuthForm";
import { Brand } from "@/components/Brand";

export default function Page() {
  return (
    <>
      <header className="top"><Brand /></header>
      <main><AuthForm mode="signup" /></main>
    </>
  );
}
