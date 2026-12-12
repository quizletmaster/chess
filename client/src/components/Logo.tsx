/** Original knight-in-a-square mark. Swap it out when you have your own branding. */
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#7a9a57" />
      <path
        d="M11 25h12v-2.2c0-1.6-.9-2.6-1.8-3.6-1-1.1-1.7-2.2-1.2-4.2l.3-1.2 2.6 1.6c.8.5 1.8.3 2.3-.5l.6-.9c.4-.7.3-1.5-.3-2l-4.3-4.3c-1-1-2.4-1.6-3.9-1.6h-.8l-.6-1.6-1.2 2.3C11.6 8.9 9.5 11.6 9.5 16c0 2.3.8 3.9 1.5 5.2.3.6-.1 1-.1 1.6z"
        fill="#f4f4ea"
      />
      <circle cx="16.4" cy="10.6" r="1" fill="#7a9a57" />
    </svg>
  );
}
