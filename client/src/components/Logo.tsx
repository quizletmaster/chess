/** Original knight mark: an ivory knight on a walnut square. */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#6b4a30" />
      <rect x="1.5" y="1.5" width="29" height="29" rx="5.5" fill="none" stroke="#8d6745" strokeWidth="1" />
      <path
        d="M10.5 26h12.5v-2.3c0-1.7-1-2.7-1.9-3.7-1-1.1-1.8-2.3-1.3-4.3l.3-1.3 2.7 1.7c.9.5 1.9.3 2.4-.5l.6-.9c.4-.7.3-1.6-.3-2.1l-4.5-4.5c-1.1-1.1-2.5-1.7-4.1-1.7h-.8l-.6-1.7-1.3 2.4c-3 1.4-5.2 4.2-5.2 8.8 0 2.4.8 4.1 1.6 5.4.3.6-.1 1-.1 1.6z"
        fill="#f2e9db"
      />
      <circle cx="16.2" cy="10.4" r="1.05" fill="#6b4a30" />
    </svg>
  );
}
