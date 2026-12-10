import { useEffect, useRef, useState } from "react";
/** A number that flashes green or red when it changes. */
export function Live({ value, fmt, className = "" }: { value: number; fmt: (v: number) => string; className?: string }) {
  const prev = useRef(value);
  const [cls, setCls] = useState("");
  useEffect(() => {
    if (value !== prev.current && prev.current) setCls(value > prev.current ? "flash-up" : "flash-down");
    prev.current = value;
    const t = setTimeout(() => setCls(""), 900);
    return () => clearTimeout(t);
  }, [value]);
  return <span className={`mono ${className} ${cls}`}>{value ? fmt(value) : "—"}</span>;
}
