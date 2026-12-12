import type { ReactNode } from "react";
import { PageSticker } from "@/components/PageSticker";

type Sticker = Parameters<typeof PageSticker>[0]["name"];

/** Shared page title block: laser title, one-line subtitle, sticker and an actions slot (right-aligned). */
export function PageHeader({ title, subtitle, sticker, tilt = "rotate-6", actions }: { title: string; subtitle?: ReactNode; sticker: Sticker; tilt?: string; actions?: ReactNode }) {
  return (
    <header className="page-header mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-3xl font-bold fx-laser" data-text={title}>{title}</h1>
          <PageSticker name={sticker} compact className={`sticker-float ${tilt}`} />
        </div>
        {subtitle && <p className="mt-1 max-w-4xl text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Quiet placeholder for lists and tables with nothing to show. */
export function EmptyState({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="empty-state mx-auto my-6 flex max-w-sm flex-col items-center gap-3 py-6 text-center text-sm text-muted-foreground">
      <span className="grid h-12 w-12 place-items-center rounded-full border border-border bg-white/5 text-primary-soft" aria-hidden="true">{icon}</span>
      <p>{children}</p>
    </div>
  );
}
