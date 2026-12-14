/** Doorline's mark, from brand/logo.svg. The ticket takes the text colour and the tear line the
 * primary colour, so it turns light with mint in dark mode, like brand/logo-on-dark.svg. */
export function LogoMark({ size = 32, label }: { size?: number; label?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M14 12H50a6 6 0 0 1 6 6v8a6 6 0 0 0 0 12v8a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6V38a6 6 0 0 0 0-12v-8a6 6 0 0 1 6-6ZM19 52V31a6.5 6.5 0 0 1 13 0v21Z"
      />
      <path
        fill="none"
        stroke="var(--primary)"
        strokeWidth={3}
        strokeLinecap="round"
        strokeDasharray="1 5"
        d="M42 17v30"
      />
    </svg>
  );
}
