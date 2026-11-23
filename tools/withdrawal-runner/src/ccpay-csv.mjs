import { normalizeAccountNumber, parseCsv } from './lib.mjs';

export const MAX_CCPAY_CSV_BYTES = 128 * 1024;
export const CCPAY_WITHDRAWAL_ACCOUNTS = 28;

/** Parse only the dated daily-close account table, not the withdrawal summary or other movement columns. */
export function parseCcpayDailyCloseCsv(csv, day) {
  if (typeof csv !== 'string' || !csv.trim() || Buffer.byteLength(csv) > MAX_CCPAY_CSV_BYTES || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd]/u.test(csv)) throw new Error('Invalid CCPay CSV encoding or size');
  const rows = parseCsv(csv.replace(/^\uFEFF/, ''));
  if (rows[0]?.length !== 2 || rows[0][0] !== 'สรุปวัน' || rows[0][1] !== day) throw new Error('CCPay CSV day does not match the selected sheet');
  const headers = ['บัญชี', 'เลขบัญชี', 'ธนาคาร', 'ประเภท', 'ยอดต้นวัน', 'ลูกค้าฝาก', 'ฝากผ่าน GW', 'แอดมินเติม', 'บอทโอน', 'บอทโอนเศษ', 'แอดมินถอน', 'ค่าธรรมเนียม', 'ค่าธรรมเนียมธนาคาร', 'ยอดปลายวัน', 'ยอดในระบบตอนนี้'];
  const sections = rows.flatMap((row, i) => row.length === 1 && row[0] === 'ยอดรายบัญชีของเรา' ? [i] : []);
  if (sections.length !== 1) throw new Error('Missing or duplicate CCPay account table');
  const header = rows[sections[0] + 1];
  if (header?.length !== headers.length || !headers.every((label, i) => header[i] === label)) throw new Error('Unexpected CCPay account table columns');
  const seen = new Set();
  const accounts = [];
  let totalCents = 0;
  let i = sections[0] + 2;
  for (; i < rows.length; i++) {
    const row = rows[i];
    if (row.length === 1 && row[0] === '') break;
    const accountName = row[0]?.trim();
    const rawNumber = row[1]?.trim() ?? '';
    const accountNumber = normalizeAccountNumber(rawNumber);
    const amount = row[8]?.trim() ?? '';
    if (row.length !== header.length || row[3]?.trim() !== 'ถอน' || !accountName || !/^[\d -]+$/.test(rawNumber) || !accountNumber || seen.has(accountNumber)
      || !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(amount)) throw new Error('Invalid or duplicate CCPay account row');
    const [whole, fraction = ''] = amount.replaceAll(',', '').split('.');
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    totalCents += cents;
    if (!Number.isSafeInteger(totalCents) || accounts.length >= 1000) throw new Error('CCPay account table exceeds the allowed limits');
    seen.add(accountNumber);
    accounts.push({ accountName, accountNumber, botOut: { amount: cents / 100 } });
  }
  if (!accounts.length || i >= rows.length || rows.slice(i + 1).some(row => row.length === header.length)) throw new Error('Empty or incomplete CCPay account table');
  return { day, accounts };
}