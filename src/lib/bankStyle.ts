/** Each bank maps to a .bank-* class in styles.css that carries its brand colour. */
const RULES: [RegExp, string][] = [
  [/KBANK|กสิกร/, "bank-kbank"],
  [/SCB|ไทยพาณิชย์/, "bank-scb"],
  [/KTB|กรุงไทย/, "bank-ktb"],
  [/BBL|กรุงเทพ/, "bank-bbl"],
  [/GSB|ออมสิน/, "bank-gsb"],
  [/TTB|ทหารไทย/, "bank-ttb"],
  [/BAY|กรุงศรี/, "bank-bay"],
  [/BAAC|เกษตร/, "bank-baac"],
  [/KKP|เกียรตินาคิน/, "bank-kkp"],
  [/CIMBT|ซีไอเอ็ม/, "bank-cimbt"],
  [/TISCO|ทิสโก/, "bank-tisco"],
  [/UOB|ยูโอบ/, "bank-uob"],
  [/LHBANK|LHBank|แลนด/, "bank-lhb"],
  [/GHB|อาคารสง/, "bank-ghb"],
  [/PROMPTPAY|พรอมทเพ/, "bank-promptpay"],
  [/TRUE|ทรู/, "bank-true"],
];

/** CSS class carrying the bank's brand color (see .bank-* in styles.css). */
export function bankClass(bank: string): string {
  const b = bank.toUpperCase();
  return RULES.find(([re]) => re.test(b))?.[1] ?? "bank-other";
}
