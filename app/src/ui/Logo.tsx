// A "U" that is also the lock: the tall arm is the share, the short arm is the token, and the coral gate is the gap between them.
const BODY = "M10 33 24 27V34a8 8 0 0 0 16 0V8H54V34a22 22 0 0 1-44 0Z";
const GATE = "M10 8H24V20.5L10 26.5Z";

export function Mark({ size = 26 }: { size?: number | string }) {
  return (
    <svg className="mark" height={size} viewBox="10 8 44 48" style={{ aspectRatio: "44 / 48" }} aria-hidden>
      <path d={BODY} fill="currentColor" />
      <path d={GATE} fill="#f0512b" />
    </svg>
  );
}

/** The mark is the U. Scales with the font size around it. */
export function Wordmark() {
  return (
    <span className="wordmark" role="img" aria-label="Unlock">
      <Mark size="0.76em" />
      <span aria-hidden>nlock</span>
    </span>
  );
}
