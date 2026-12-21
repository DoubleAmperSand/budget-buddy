import * as XLSX from 'xlsx';
import { ParsedTransaction } from './ofxParser';

export function parseExcelTransactions(buffer: Buffer): ParsedTransaction[] {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const transactions: ParsedTransaction[] = [];

  // Try each sheet - use the first one that looks like transactions
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null });

    if (rows.length < 2) continue;

    // Find the header row by looking for date/amount columns
    const headerIdx = findHeaderRow(rows);
    if (headerIdx === -1) continue;

    const headers = (rows[headerIdx] as unknown[]).map(h =>
      h ? String(h).toLowerCase().trim() : ''
    );

    const dateCol = findCol(headers, ['date', 'transaction date', 'trans date', 'posted date']);
    const amountCol = findCol(headers, ['amount', 'debit', 'credit', 'transaction amount']);
    const debitCol = findCol(headers, ['debit', 'debit amount', 'withdrawals']);
    const creditCol = findCol(headers, ['credit', 'credit amount', 'deposits']);
    const descCol = findCol(headers, ['description', 'details', 'particulars', 'reference', 'memo', 'narrative', 'payee']);
    const refCol = findCol(headers, ['reference', 'ref', 'transaction id', 'id', 'code']);

    if (dateCol === -1) continue;
    if (amountCol === -1 && debitCol === -1 && creditCol === -1) continue;

    for (let i = headerIdx + 1; i < rows.length; i++) {
      const row = rows[i] as unknown[];
      if (!row || row.every(c => c === null || c === '')) continue;

      const rawDate = row[dateCol];
      const date = parseDate(rawDate);
      if (!date) continue;

      let amount: number;

      if (amountCol !== -1) {
        amount = parseNumber(row[amountCol]);
      } else {
        // Separate debit/credit columns
        const debit = debitCol !== -1 ? parseNumber(row[debitCol]) : 0;
        const credit = creditCol !== -1 ? parseNumber(row[creditCol]) : 0;
        // Debits are money going out (negative), credits are money coming in (positive)
        amount = credit - Math.abs(debit);
      }

      if (isNaN(amount)) continue;

      const description = descCol !== -1 && row[descCol]
        ? String(row[descCol]).trim()
        : 'Unknown';

      const reference = refCol !== -1 && row[refCol]
        ? String(row[refCol]).trim()
        : undefined;

      transactions.push({ date, amount, description, reference });
    }

    if (transactions.length > 0) break; // Found transactions, stop looking at other sheets
  }

  return transactions;
}

function findHeaderRow(rows: unknown[][]): number {
  const dateKeywords = ['date', 'transaction', 'posted'];
  const amountKeywords = ['amount', 'debit', 'credit', 'balance'];

  for (let i = 0; i < Math.min(10, rows.length); i++) {
    const row = rows[i] as unknown[];
    if (!row) continue;
    const cells = row.map(c => c ? String(c).toLowerCase() : '');
    const hasDate = cells.some(c => dateKeywords.some(k => c.includes(k)));
    const hasAmount = cells.some(c => amountKeywords.some(k => c.includes(k)));
    if (hasDate && hasAmount) return i;
  }
  return -1;
}

function findCol(headers: string[], options: string[]): number {
  for (const opt of options) {
    const idx = headers.findIndex(h => h.includes(opt));
    if (idx !== -1) return idx;
  }
  return -1;
}

function parseDate(raw: unknown): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) return raw;
  if (typeof raw === 'number') {
    // Excel serial date
    return new Date((raw - 25569) * 86400 * 1000);
  }
  if (typeof raw === 'string') {
    const d = new Date(raw);
    if (!isNaN(d.getTime())) return d;
    // Try NZ format DD/MM/YYYY
    const nz = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (nz) return new Date(parseInt(nz[3]), parseInt(nz[2]) - 1, parseInt(nz[1]));
  }
  return null;
}

function parseNumber(raw: unknown): number {
  if (raw === null || raw === undefined || raw === '') return NaN;
  if (typeof raw === 'number') return raw;
  const str = String(raw).replace(/[$,\s]/g, '').replace(/\((.+)\)/, '-$1');
  return parseFloat(str);
}
