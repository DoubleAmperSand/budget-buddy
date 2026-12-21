export interface ParsedTransaction {
  date: Date
  amount: number
  description: string
  reference?: string
  memo?: string
}

/**
 * Parse a QIF (Quicken Interchange Format) file buffer into transactions.
 * Handles Bank, Cash, CCard, Invst, Oth A, Oth L account types.
 */
export function parseQif(buffer: Buffer): ParsedTransaction[] {
  const text = buffer.toString('utf-8')
  const transactions: ParsedTransaction[] = []

  // Split into records by ^ delimiter
  const records = text.split(/\^[\r\n]+/)

  for (const record of records) {
    const lines = record.split(/[\r\n]+/).filter(l => l.trim())
    if (!lines.length) continue

    let date: Date | null = null
    let amount: number | null = null
    let payee = ''
    let memo = ''
    let number = ''

    for (const line of lines) {
      const code = line[0]
      const value = line.slice(1).trim()

      switch (code) {
        case 'D': date = parseQifDate(value); break
        case 'T': amount = parseFloat(value.replace(/,/g, '')); break
        case 'P': payee = value; break
        case 'M': memo = value; break
        case 'N': number = value; break
      }
    }

    if (date && amount !== null && (payee || memo)) {
      transactions.push({
        date,
        amount,
        description: payee || memo,
        reference: number || undefined,
        memo: memo && memo !== payee ? memo : undefined,
      })
    }
  }

  return transactions
}

/** Parse QIF date formats: D/M/YY, D/M/YYYY, M/D/YY, M-D-YYYY, YYYY/MM/DD */
function parseQifDate(raw: string): Date | null {
  // Try YYYY-MM-DD or YYYY/MM/DD first
  const iso = raw.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/)
  if (iso) return new Date(parseInt(iso[1]), parseInt(iso[2]) - 1, parseInt(iso[3]))

  // D/M/YY or D/M/YYYY — NZ/AU convention
  const dmy = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/)
  if (dmy) {
    let year = parseInt(dmy[3])
    if (year < 100) year += year < 50 ? 2000 : 1900
    return new Date(year, parseInt(dmy[2]) - 1, parseInt(dmy[1]))
  }

  // Try native parse as fallback
  const d = new Date(raw)
  return isNaN(d.getTime()) ? null : d
}
