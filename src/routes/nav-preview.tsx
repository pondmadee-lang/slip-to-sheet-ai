// TEMPORARY layout-check page: renders the header alone so its single-row
// arrangement can be measured. Deleted right after verification.
import { createFileRoute } from "@tanstack/react-router";
import { Nav } from "@/components/Nav";

export const Route = createFileRoute("/nav-preview")({ component: Page });

function Page() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4">
      <Nav />
      <div className="rounded-2xl bg-card p-6 text-sm text-muted-foreground">
        ตัวอย่างเนื้่อหา
      </div>
    </div>
  );
}
