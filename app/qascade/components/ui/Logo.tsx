export function LogoMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#1B2A48" />
      <path d="M8 10h11M8 16h16M8 22h8" stroke="#7D8CFF" strokeWidth="3" strokeLinecap="round" />
      <circle cx="22.5" cy="22" r="3" fill="#A78BFA" />
    </svg>
  );
}
