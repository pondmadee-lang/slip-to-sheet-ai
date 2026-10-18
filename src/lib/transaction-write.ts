/** Guard incoming transfers without changing historical rows or formula J. */
export function checkedTransactionRow(values: (string | number)[], allowed?: ReadonlySet<string>) {
  const row = [...values];
  if (allowed) {
    const transfer = row[4] === "ย้ายเงิน";
    const required = transfer ? [3, 7] : [3];
    const missing = required.filter((i) => !String(row[i] ?? "").trim() || !allowed.has(String(row[i]).trim()));
    if (missing.length) {
      row[11] = "รอตรวจ";
      const unknown = missing.map((i) => String(row[i] ?? "").trim()).filter(Boolean);
      if (unknown.length) row[2] = `${row[2] ?? ""} ไม่พบ: ${unknown.join(", ")}`.trim();
      missing.forEach((i) => { row[i] = ""; });
    }
  }
  if (row[4] === "ย้ายเงิน" && String(row[7] ?? "").trim()) {
    const type = String(row[8] ?? "").trim();
    if (type && type !== "รับเงิน") throw new Error("รายการโอนเข้าต้องระบุ รับเงิน ในช่อง I");
    row[8] = "รับเงิน";
  }
  return row;
}