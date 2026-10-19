import { createFileRoute } from "@tanstack/react-router";
import { Nav } from "@/components/Nav";

export const Route = createFileRoute("/nav-preview")({
  component: () => (
    <div className="min-h-screen px-3">
      <Nav />
      <div className="h-40 rounded-2xl border border-border bg-card" />
    </div>
  ),
});
