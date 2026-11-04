import { telegramCall } from "./telegram.server";
import { balanceTestMode } from "./balance-test.server";

const USERNAME = "Helpmeanythingbot";
const GROUP = "ห้องส่งรูปปิดยอดรายวัน WC";
const WEBHOOK = "https://slip-to-sheet-ai.pondmadee.workers.dev/api/public/telegram/balance-webhook";
export type BalanceBotSetup = {
  username: string; groups: { id: string; title: string }[]; connected: boolean; testOnly: boolean;
  configuredChat: string; needsSecret: boolean; readsPhotos: boolean; pending: number;
};
/** Authenticated Worker RPC only. Never returns tokens, message bodies or secret URLs. */
export async function balanceBotSetup(connect = false): Promise<BalanceBotSetup> {
  if (connect && process.env["BALANCE_MODE"] === "disabled") throw new Error("Balance bot disabled");
  const call = (method: string, body: object = {}) => telegramCall(method, body, "balance");
  const me = (await call("getMe")).result;
  if (String(me?.username).toLowerCase() !== USERNAME.toLowerCase()) throw new Error("Wrong balance bot");
  let info = (await call("getWebhookInfo")).result;
  const configuredChat = process.env["BALANCE_TELEGRAM_CHAT_ID"] ?? "";
  const secret = process.env["BALANCE_TELEGRAM_WEBHOOK_SECRET"];
  const groups = new Map<string, { id: string; title: string }>();
  if (!info.url) {
    // No offset: inspect pending updates without acknowledging or discarding messages.
    const updates = (await call("getUpdates", { timeout: 0, limit: 100 })).result;
    for (const update of Array.isArray(updates) ? updates : []) {
      const m = update.message;
      if (["group", "supergroup"].includes(m?.chat?.type) && m.chat.title === GROUP &&
          String(m.text ?? "").trim().toLowerCase() === `/start@${USERNAME.toLowerCase()}`)
        groups.set(String(m.chat.id), { id: String(m.chat.id), title: m.chat.title });
    }
  }
  let readsPhotos = !!me.can_read_all_group_messages;
  if (configuredChat) {
    const group = (await call("getChat", { chat_id: configuredChat })).result;
    if (group?.title !== GROUP || !["group", "supergroup"].includes(group.type)) throw new Error("Wrong balance group");
    groups.set(configuredChat, { id: configuredChat, title: group.title });
    const member = (await call("getChatMember", { chat_id: configuredChat, user_id: me.id })).result;
    readsPhotos ||= ["administrator", "creator"].includes(member?.status);
  }
  if (connect) {
    if (!configuredChat || !secret || !readsPhotos || (info.url && info.url !== WEBHOOK)) throw new Error("Balance bot setup incomplete");
    await call("setWebhook", { url: WEBHOOK, secret_token: secret, allowed_updates: ["message"], max_connections: 1, drop_pending_updates: false });
    info = (await call("getWebhookInfo")).result;
  }
  return { username: me.username, groups: [...groups.values()], connected: info.url === WEBHOOK, testOnly: balanceTestMode(),
    configuredChat, needsSecret: !secret, readsPhotos, pending: Number(info.pending_update_count ?? 0) };
}
