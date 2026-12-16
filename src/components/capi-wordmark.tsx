/** Compact signature for light backgrounds on the public pages. */
export function CapiWordmark() {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: ".34em",
        color: "#0b302b",
        fontFamily: "Manrope, system-ui, sans-serif",
        fontWeight: 800,
        fontSize: "clamp(20px, 1.74vw, 26px)",
        letterSpacing: "-.06em",
        lineHeight: 1,
      }}
    >
      <svg width="1.55em" height="1.55em" viewBox="0 0 40 40" fill="none" aria-hidden>
        <path
          fill="#15cb86"
          d="M24 11c8.6 0 15 5.7 15 13 0 3.6-1 6-3.5 8.5l1.3 5.4c.2.9-.4 1.3-1.2 1L28 36.4a17 17 0 0 1-4 .5C16 37 9.5 31 9.5 24S16 11 24 11Z"
        />
        <path
          fill="#007857"
          d="M16.8 1C8 1 1 7.4 1 15.6c0 3.2 1.2 6.4 3.4 9l-2 6.1c-.3 1 .3 1.5 1.2 1.2l7.1-2.9a18 18 0 0 0 6.1 1.1c8.7 0 15.7-6.5 15.7-14.5S25.5 1 16.8 1Z"
        />
        <path
          d="M21.5 11.2a6.6 6.6 0 1 0 0 8.9"
          stroke="white"
          strokeWidth="3.6"
          strokeLinecap="round"
        />
      </svg>
      CapiConversa
    </span>
  );
}
