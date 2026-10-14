import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  bangkokTime,
  matchAccount,
  parseCommand,
  resolveCode,
  tabNameFor,
  toNum,
  type LedgerTx,
  type MasterAccount,
} from "./ledger";

const isDateTab = (t: string) => /^\d{6}$/.test(t);
const tabOrder = (t: string) => Number(t.slice(4, 6) + t.slice(2, 4) + t.slice(0, 2));

async function loadState() {
  const s = await import("./sheets.server");
  const today = tabNameFor();
  const tabs = (await s.listTabs()).map((t) => t.title);
  const dated = tabs.filter(isDateTab).sort((a, b) => tabOrder(a) - tabOrder(b));
  const hasToday = tabs.includes(today);
  const source = hasToday ? today : (dated[dated.length - 1] ?? "ต้นฉบับ");
  const prev = dated.filter((t) => tabOrder(t) < tabOrder(today)).pop();
  const ranges = [s.rng(source, "U2:AH400"), s.rng("Slip Account Mapping", "A2:G400"), s.rng(source, "A2:L800")];
  if (prev) ranges.push(s.rng(prev, "C2:C800"));
  const [uRows, mapRows, txRows, prevNotes] = await s.batchGet(ranges);

  const codes = new Map<string, string>();
  for (const r of mapRows) if (r[0] && r[1]) codes.set(r[1].trim(), String(r[0]).trim());

  const accounts: MasterAccount[] = [];
  uRows.forEach((r, i) => {
    const name = (r[0] ?? "").trim();
    if (!name) return;
    const num = (name.match(/(\d{6,})\s*$/)?.[1] ?? "").trim();
    accounts.push({
      row: i + 2,
      name,
      bank: (r[1] ?? "").trim(),
      number: num,
      code: codes.get(name),
      carry: toNum(r[2]),
      received: toNum(r[3]),
      cashIn: toNum(r[4]),
      moved: toNum(r[5]),
      withdrawn: toNum(r[6]),
      fee: toNum(r[7]),
      outstanding: toNum(r[8]),
      deposits: r[9] ?? "",
      withdrawals: r[10] ?? "",
      net: toNum(r[11]),
      status: r[12] ?? "",
      group: r[13] ?? "",
    });
  });

  const transactions: LedgerTx[] = hasToday
    ? txRows
        .map((r, i) => ({
          row: i + 2,
          author: r[0] ?? "",
          time: r[1] ?? "",
          note: r[2] ?? "",
          from: r[3] ?? "",
          fromType: r[4] ?? "",
          out: r[6] ?? "",
          to: r[7] ?? "",
          toType: r[8] ?? "",
          in: r[9] ?? "",
          fee: r[10] ?? "",
          status: r[11] ?? "",
        }))
        .filter((t) => t.time || t.from || t.to)
    : [];
  const refs = new Set<string>();
  for (const t of transactions) refs.add(t.note.trim());
  for (const r of prevNotes ?? []) if (r[0]) refs.add(String(r[0]).trim());
  return { today, hasToday, source, accounts, transactions, refs, sheets: s };
}

export const getDashboard = createServerFn({ method: "GET" }).handler(async () => {
  const st = await loadState();
  return {
    today: st.today,
    hasToday: st.hasToday,
    source: st.source,
    accounts: st.accounts,
    transactions: st.transactions,
  };
});

export const scanSlip = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z.object({ image: z.string().startsWith("data:image/").max(8_000_000) }).parse(d),
  )
  .handler(async ({ data }) => {
    const { readSlip } = await import("./ai.server");
    const [slip, st] = await Promise.all([readSlip(data.image), loadState()]);
    const from = matchAccount(st.accounts, { number: slip.from_account, name: slip.from_name, bank: slip.from_bank });
    const to = matchAccount(st.accounts, { number: slip.to_account, name: slip.to_name, bank: slip.to_bank });
    const ref = slip.reference?.trim();
    let duplicate: string | null = null;
    if (ref && st.refs.has(`REF:${ref}`)) duplicate = "เลขอ้างอิงนี้ถูกบันทึกไปแล้ว";
    else if (slip.amount && slip.time) {
      const dup = st.transactions.find(
        (t) =>
          t.time === slip.time &&
          Math.abs(toNum(t.out)) === slip.amount &&
          (!from || t.from === from.name),
      );
      if (dup) duplicate = `พบรายการเวลาและยอดเดียวกัน (แถว ${dup.row})`;
    }
    return { slip, fromName: from?.name ?? null, toName: to?.name ?? null, duplicate };
  });

const SaveInput = z.object({
  kind: z.enum(["transfer", "withdraw"]),
  from: z.string().min(1).max(200),
  to: z.string().max(200).optional(),
  amount: z.number().positive().max(100_000_000),
  fee: z.number().min(0).max(100_000).optional(),
  time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  author: z.string().min(1).max(60),
  reference: z.string().max(80).optional(),
});

async function save(input: z.infer<typeof SaveInput>) {
  const st = await loadState();
  if (input.reference && st.refs.has(`REF:${input.reference}`))
    throw new Error("สลิปซ้ำ: เลขอ้างอิงนี้ถูกบันทึกแล้ว");
  const s = st.sheets;
  const created = await s.ensureTab(st.today);
  const [rows] = await s.batchGet([s.rng(st.today, "A1:L800")]);
  let last = 1;
  rows.forEach((r, i) => {
    if ([0, 1, 3, 6, 7, 9].some((c) => (r[c] ?? "").toString().trim())) last = i + 1;
  });
  const row = last + 1;
  const time = input.time ?? bangkokTime();
  const fee = input.fee ? -Math.abs(input.fee) : "-";
  const note = input.reference ? `REF:${input.reference}` : "";
  const values =
    input.kind === "withdraw"
      ? [input.author, time, note, input.from, "กดเงิน", "", -input.amount, "", "", "", fee, "สำเร็จ"]
      : [input.author, time, note, input.from, "ย้ายเงิน", "", -input.amount, input.to ?? "", "รับเงิน", input.amount, fee, "สำเร็จ"];
  await s.writeRow(st.today, row, values);
  return { tab: st.today, row, created };
}

export const saveTransaction = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => SaveInput.parse(d))
  .handler(async ({ data }) => save(data));

export const runCommand = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ command: z.string().max(100), author: z.string().min(1).max(60) }).parse(d))
  .handler(async ({ data }) => {
    const cmd = parseCommand(data.command);
    if (cmd.kind === "error") throw new Error(cmd.message);
    const st = await loadState();
    if (cmd.kind === "withdraw") {
      const acc = st.accounts.find((a) => a.row === cmd.row);
      if (!acc) throw new Error(`ไม่พบบัญชีที่แถว U${cmd.row}`);
      const r = await save({ kind: "withdraw", from: acc.name, amount: cmd.amount, time: cmd.time, author: data.author });
      return { ...r, summary: `กดเงิน ${cmd.amount.toLocaleString()} ฿ จาก ${acc.name}` };
    }
    const from = resolveCode(st.accounts, cmd.fromCode);
    const to = resolveCode(st.accounts, cmd.toCode);
    if (!from) throw new Error(`ไม่พบบัญชีรหัส ${cmd.fromCode}`);
    if (!to) throw new Error(`ไม่พบบัญชีรหัส ${cmd.toCode}`);
    const r = await save({ kind: "transfer", from: from.name, to: to.name, amount: cmd.amount, time: cmd.time, author: data.author });
    return { ...r, summary: `ย้ายเงิน ${cmd.amount.toLocaleString()} ฿ ${from.name} → ${to.name}` };
  });
