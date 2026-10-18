import { auditReceivedDay, type ReceivedFinding } from "./received-audit";
import { rangeTabs } from "./daily-comparison";
import { batchGet, listTabs, rng } from "./sheets.server";

export async function receivedAudit(from: string, to: string) {
  const tabs = rangeTabs((await listTabs()).map((t) => t.title), from, to);
  const findings: ReceivedFinding[] = [];
  for (let offset = 0; offset < tabs.length; offset += 20) {
    const chunk = tabs.slice(offset, offset + 20);
    const grids = await batchGet(chunk.flatMap((tab) => [rng(tab, "A2:L"), rng(tab, "U2:X")]), true);
    chunk.forEach((tab, i) => findings.push(...auditReceivedDay(tab, grids[i * 2] ?? [], grids[i * 2 + 1] ?? [])));
  }
  return { from, to, days: tabs.length, findings, checkedAt: new Date().toISOString() };
}