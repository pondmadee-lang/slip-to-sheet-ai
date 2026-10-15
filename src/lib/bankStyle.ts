/** CSS class carrying the bank's brand color (see .bank-* in styles.css). */
export function bankClass(bank: string): string {
  const b = bank.toUpperCase();
  if (/KBANK|กสิกร/.test(b)) return "bank-kbank";
  if (/SCB|ไทยพาณิชย์/.test(b)) return "bank-scb";
  if (/KTB|กรุงไทย/.test(b)) return "bank-ktb";
  if (/BBL|กรุงเทพ/.test(b)) return "bank-bbl";
  if (/GSB|ออมสิน/.test(b)) return "bank-gsb";
  if (/TTB|ทหารไทย/.test(b)) return "bank-ttb";
  if (/BAY|กรุงศรี/.test(b)) return "bank-bay";
  return "bank-other";
}
