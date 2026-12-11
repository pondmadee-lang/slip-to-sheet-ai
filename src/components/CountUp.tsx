import { useEffect, useRef, useState } from "react";

/** Counts a figure up from zero on first show, and between values on later changes.
 *  Renders the final value on the server, in tests and for reduced-motion users. */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const [shown, setShown] = useState(value);
  const from = useRef<number | null>(null);
  useEffect(() => {
    const still = import.meta.env.MODE === "test" || typeof requestAnimationFrame !== "function"
      || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const start = from.current ?? 0;
    from.current = value;
    if (still || start === value) { setShown(value); return; }
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / 700);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(p >= 1 ? value : Math.round((start + (value - start) * eased) * 100) / 100);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    setShown(start);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{format(shown)}</>;
}
