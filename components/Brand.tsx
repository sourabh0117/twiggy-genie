import Link from "next/link";

export function Brand() {
  return (
    <Link href="/" className="brand">
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="30" height="30">
          <path d="M4 17h24a12 12 0 0 1-24 0Z" fill="var(--chili)" />
          <path d="M11 12c-2-3 2-4 0-7m6 7c-2-3 2-4 0-7m6 7c-2-3 2-4 0-7" stroke="var(--marigold)" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </svg>
      </span>
      <span>Twiggy <em>Genie</em></span>
    </Link>
  );
}
