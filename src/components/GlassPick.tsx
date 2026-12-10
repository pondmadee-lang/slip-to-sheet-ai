import { GlassSelect } from "@/components/liquid-glass/glass-select";

/** Value a Liquid Glass select uses for an empty choice ("" reads as "nothing selected" there). */
const EMPTY = "__empty__";

export type GlassPickOption = { value: string; label: string };

/**
 * Glass dropdown for page pickers (day tab, month, date range) with a plain
 * string API like a native <select>; the label is kept for screen readers only.
 */
export function GlassPick({ label, value, options, onChange, className = "" }: { label: string; value: string; options: readonly GlassPickOption[]; onChange: (value: string) => void; className?: string }) {
  return (
    <GlassSelect
      label={<span className="sr-only">{label}</span>}
      value={value === "" ? EMPTY : value}
      options={options.map((o) => ({ value: o.value === "" ? EMPTY : o.value, label: o.label }))}
      onValueChange={(next) => { if (next !== null) onChange(next === EMPTY ? "" : next); }}
      className={`glass-pick !gap-0 ${className}`}
    />
  );
}
