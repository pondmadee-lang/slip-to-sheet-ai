import { handleWorkerRequest } from "./lib/worker-handler.server";
export { BalanceAlbum } from "./lib/balance-album.server";

// Worker serves only Telegram and authenticated recovery commands; UI stays Vercel.
export default { fetch(request: Request, env: { BALANCE_ALBUMS: { getByName(name: string): { fetch(request: Request): Promise<Response> } } }) {
  if (new URL(request.url).pathname === "/api/public/telegram/balance-webhook" && request.method === "POST")
    return env.BALANCE_ALBUMS.getByName("balance-test-group").fetch(request);
  return handleWorkerRequest(request);
} };
