import { handleWorkerRequest } from "./lib/worker-handler.server";

// Worker serves only Telegram and authenticated recovery commands; UI stays Vercel.
export default { fetch: handleWorkerRequest };
