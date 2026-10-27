import { createFileRoute } from "@tanstack/react-router";

// Public Telegram delivery belongs to the Worker, never to the web host.
export const Route = createFileRoute("/api/public/telegram/webhook")({
  server: { handlers: { POST: () => new Response("Not found", { status: 404 }) } },
});
