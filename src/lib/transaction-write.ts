/** Guard incoming transfers without changing historical rows or formula J. */
export function checkedTransactionRow(values: (string | number)[]) {
  const row = [...values];
  if (row[4] === "ย้ายเงิน" && String(row[7] ?? "").trim()) {
    const type = String(row[8] ?? "").trim();
    if (type && type !== "รับเงิน") throw new Error("รายการโอนเข้าต้องระบุ รับเงิน ในช่อง I");
    row[8] = "รับเงิน";
  }
  return row;
}