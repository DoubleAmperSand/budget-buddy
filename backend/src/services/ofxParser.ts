export interface ParsedTransaction {
  date: Date;
  amount: number;
  description: string;
  reference?: string;
  memo?: string;
}

export function parseOFX(content: string): ParsedTransaction[] {
  const transactions: ParsedTransaction[] = [];

  // OFX is SGML-like. We extract STMTTRN blocks.
  const stmtBlocks = content.match(/<STMTTRN>[\s\S]*?<\/STMTTRN>/gi) || [];

  for (const block of stmtBlocks) {
    const date = extractTag(block, 'DTPOSTED');
    const amountStr = extractTag(block, 'TRNAMT');
    const name = extractTag(block, 'NAME');
    const memo = extractTag(block, 'MEMO');
    const fitid = extractTag(block, 'FITID');

    if (!date || !amountStr) continue;

    const amount = parseFloat(amountStr.replace(',', '.'));
    if (isNaN(amount)) continue;

    transactions.push({
      date: parseOFXDate(date),
      amount,
      description: cleanText(name || memo || 'Unknown'),
      reference: fitid || undefined,
      memo: memo ? cleanText(memo) : undefined
    });
  }

  return transactions;
}

function extractTag(content: string, tag: string): string | null {
  // Handle both <TAG>value</TAG> and <TAG>value (no closing tag - common in OFX)
  const withClose = new RegExp(`<${tag}>([^<]+)<\/${tag}>`, 'i');
  const withoutClose = new RegExp(`<${tag}>([^\r\n<]+)`, 'i');

  const match = content.match(withClose) || content.match(withoutClose);
  return match ? match[1].trim() : null;
}

function parseOFXDate(dateStr: string): Date {
  // OFX dates: YYYYMMDDHHMMSS or YYYYMMDD or YYYYMMDD[+-offset]
  const clean = dateStr.replace(/\[.*\]/, '').trim();
  const year = parseInt(clean.substring(0, 4));
  const month = parseInt(clean.substring(4, 6)) - 1;
  const day = parseInt(clean.substring(6, 8));
  const hour = clean.length >= 10 ? parseInt(clean.substring(8, 10)) : 0;
  const min = clean.length >= 12 ? parseInt(clean.substring(10, 12)) : 0;
  return new Date(year, month, day, hour, min);
}

function cleanText(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .trim();
}
