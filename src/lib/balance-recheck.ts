/** Select each received photo once, preserving its original closing day and send time. */
export function selectBalanceRechecks<T extends { chat: string; message: string; file: string; sentAt: string; day: string }>(
  evidence: T[], start: Date, end: Date, chat: string,
): T[] {
  const lower = start.getTime(), upper = end.getTime();
  if (!Number.isFinite(lower) || !Number.isFinite(upper) || lower >= upper || !chat) throw new Error("Invalid recheck window");
  const unique = new Map<string, T>();
  for (const item of evidence) {
    const time = Date.parse(item.sentAt);
    if (item.chat === chat && item.file && item.day && time >= lower && time < upper)
      unique.set(`${item.chat}:${item.message}`, item);
  }
  return [...unique.values()].sort((a, b) => a.sentAt.localeCompare(b.sentAt) || Number(a.message) - Number(b.message));
}
