export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  if (field || row.length) {
    row.push(field.replace(/\r$/, ''));
    rows.push(row);
  }
  return rows;
}

export function columnIndex(letters) {
  return [...letters.toUpperCase()].reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

export function bangkokDay(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function previousBangkokDay(date = new Date()) {
  const value = new Date(`${bangkokDay(date)}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() - 1);
  return value.toISOString().slice(0, 10);
}

export function sheetTabName(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error(`Invalid day: ${day}`);
  const parsed = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) throw new Error(`Invalid day: ${day}`);
  const [year, month, date] = day.split('-').map(Number);
  const buddhistYear = String((year + 543) % 100).padStart(2, '0');
  return `${String(date).padStart(2, '0')}/${String(month).padStart(2, '0')}/${buddhistYear}`;
}

export function normalizeAccountNumber(value) {
  const groups = String(value ?? '').match(/\d[\d\s-]{8,}\d/g) ?? [];
  return groups.length ? groups.at(-1).replace(/\D/g, '') : '';
}

export function sheetAccountName(value) {
  const accountNumber = normalizeAccountNumber(value);
  if (!accountNumber) return '';
  const raw = String(value ?? '');
  const accountMatch = raw.match(/\d[\d\s-]{8,}\d/g)?.at(-1) ?? '';
  return raw.slice(0, raw.lastIndexOf(accountMatch))
    .replace(/\b[A-Z]{2,6}\b\s*$/, '')
    .trim();
}

export function normalizeName(value) {
  return String(value ?? '')
    .replace(/^(นางสาว|นาง|นาย|เด็กชาย|เด็กหญิง|ด\.ช\.|ด\.ญ\.)\s*/, '')
    .replace(/[\s._-]/g, '')
    .toLocaleLowerCase('th-TH');
}

export function namesMatch(sheetName, ccpayName) {
  const sheet = normalizeName(sheetName);
  const ccpay = normalizeName(ccpayName);
  return sheet.length >= 3 && ccpay.length >= 3 && (ccpay.startsWith(sheet) || sheet.startsWith(ccpay));
}

export function buildPlan(accounts, rows, config) {
  const accountColumn = columnIndex(config.accountColumn);
  const targetColumn = columnIndex(config.targetColumn);
  const headers = rows[0] ?? [];
  if (headers[accountColumn]?.trim() !== config.expectedAccountHeader) {
    throw new Error(`Unexpected ${config.accountColumn}1 header: ${headers[accountColumn] ?? '(empty)'}`);
  }
  if (headers[targetColumn]?.trim() !== config.expectedTargetHeader) {
    throw new Error(`Unexpected ${config.targetColumn}1 header: ${headers[targetColumn] ?? '(empty)'}`);
  }

  const sourceByNumber = new Map();
  for (const account of accounts) {
    const number = normalizeAccountNumber(account.accountNumber);
    if (!number || sourceByNumber.has(number)) throw new Error(`Duplicate/invalid CCPay account: ${number || account.accountNumber}`);
    sourceByNumber.set(number, account);
  }

  const updates = [];
  const missingInCcpay = [];
  const seen = new Set();
  const matchedNumbers = new Set();

  for (let index = 1; index < rows.length; index += 1) {
    const label = rows[index][accountColumn]?.trim();
    if (!label) continue;
    const number = normalizeAccountNumber(label);
    if (!number) continue;
    if (seen.has(number)) throw new Error(`Duplicate sheet account ${number} at row ${index + 1}`);
    seen.add(number);

    const source = sourceByNumber.get(number);
    if (!source) {
      missingInCcpay.push({ row: index + 1, accountNumber: number, sheetName: sheetAccountName(label) });
      continue;
    }

    const sheetName = sheetAccountName(label);
    if (!namesMatch(sheetName, source.accountName)) {
      throw new Error(`Name mismatch at row ${index + 1}, ${number}: sheet="${sheetName}" CCPay="${source.accountName}"`);
    }

    const rawAmount = source.botOut?.amount;
    if ((typeof rawAmount !== 'number' && typeof rawAmount !== 'string') || String(rawAmount).trim() === '') throw new Error(`Missing botOut amount for ${number}`);
    const sourceAmount = Number(rawAmount);
    if (!Number.isFinite(sourceAmount) || sourceAmount < 0) throw new Error(`Invalid botOut amount for ${number}`);
    const amount = sourceAmount === 0 ? 0 : -Math.abs(sourceAmount);
    const previousValue = rows[index][targetColumn] ?? '';
    const previousNumber = Number(previousValue.replace(/,/g, ''));
    matchedNumbers.add(number);
    updates.push({
      row: index + 1,
      cell: `${config.targetColumn}${index + 1}`,
      accountNumber: number,
      sheetName,
      sheetLabel: label,
      ccpayName: source.accountName,
      sourceAmount,
      amount,
      previousValue,
      changed: previousValue.trim() === '' || !Number.isFinite(previousNumber) || Math.abs(previousNumber - amount) > 0.001,
    });
  }

  const missingInSheet = accounts
    .filter((account) => !matchedNumbers.has(normalizeAccountNumber(account.accountNumber)))
    .map((account) => ({ accountNumber: account.accountNumber, ccpayName: account.accountName }));
  if (missingInSheet.length) throw new Error(`CCPay accounts missing from sheet: ${JSON.stringify(missingInSheet)}`);
  if (!updates.length) throw new Error('No matching accounts found');
  return { updates, missingInCcpay, total: updates.reduce((sum, item) => sum + item.sourceAmount, 0) };
}
