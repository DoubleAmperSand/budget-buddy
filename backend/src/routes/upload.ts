import { Router, Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import multer from 'multer';
import { parseOFX } from '../services/ofxParser';
import { parseExcelTransactions } from '../services/excelParser';
import { parseQif } from '../services/qifParser';
import { autoReconcileTransactions } from '../services/autoReconcile';
import { getAccounts } from './accounts';

const router = Router();
const prisma = new PrismaClient();

const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB
  fileFilter: (_req, file, cb) => {
    const allowed = ['.ofx', '.qfx', '.qif', '.xlsx', '.xls', '.csv'];
    const ext = '.' + file.originalname.split('.').pop()?.toLowerCase();
    if (allowed.includes(ext)) cb(null, true);
    else cb(new Error(`Unsupported file type: ${ext}`));
  }
});

// POST /api/upload - upload a bank transaction file
router.post('/', upload.single('file'), async (req: Request, res: Response) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file provided' });

    const { account } = req.body;
    if (!account) {
      return res.status(400).json({ error: 'Account is required' });
    }
    const allAccounts = await getAccounts();
    const transactionAccounts = allAccounts.filter(a => a.accountType === 'transaction').map(a => a.id);
    if (!transactionAccounts.includes(account)) {
      return res.status(400).json({ error: `Invalid account. Must be one of: ${transactionAccounts.join(', ')}` });
    }

    const filename = req.file.originalname;
    const ext = filename.split('.').pop()?.toLowerCase();
    let fileFormat: string;
    let parsedTxns;

    if (ext === 'ofx' || ext === 'qfx') {
      fileFormat = 'ofx';
      const content = req.file.buffer.toString('utf8');
      parsedTxns = parseOFX(content);
    } else if (ext === 'qif') {
      fileFormat = 'qif';
      parsedTxns = parseQif(req.file.buffer);
    } else if (ext === 'xlsx' || ext === 'xls') {
      fileFormat = 'excel';
      parsedTxns = parseExcelTransactions(req.file.buffer);
    } else if (ext === 'csv') {
      fileFormat = 'csv';
      // Basic CSV parsing via xlsx
      parsedTxns = parseExcelTransactions(req.file.buffer);
    } else {
      return res.status(400).json({ error: 'Unsupported file format' });
    }

    if (parsedTxns.length === 0) {
      return res.status(400).json({ error: 'No transactions found in file. Check the file format.' });
    }

    // Robust duplicate detection:
    // - OFX/QFX: use unique FITID reference (very reliable)
    // - Excel/CSV: fallback to date + amount + description fingerprint
    const existing = await prisma.transaction.findMany({
      where: { account },
      select: { reference: true, date: true, amount: true, description: true }
    });

    const existingByRef = new Set<string>();
    const existingByFingerprint = new Set<string>();

    existing.forEach(t => {
      if (t.reference) {
        existingByRef.add(`${t.reference}::${t.amount}`);
      }
      // Always build a fingerprint regardless — catches Excel duplicates
      const dateStr = new Date(t.date).toISOString().slice(0, 10);
      existingByFingerprint.add(`${dateStr}::${t.amount}::${t.description.slice(0, 40).toLowerCase()}`);
    });

    const newTxns = parsedTxns.filter(t => {
      // If transaction has a reference (OFX FITID), use that — most reliable
      if (t.reference) {
        return !existingByRef.has(`${t.reference}::${t.amount}`);
      }
      // Fallback: date + amount + description fingerprint
      const dateStr = t.date.toISOString().slice(0, 10);
      const fingerprint = `${dateStr}::${t.amount}::${t.description.slice(0, 40).toLowerCase()}`;
      return !existingByFingerprint.has(fingerprint);
    });

    const duplicateCount = parsedTxns.length - newTxns.length;

    // Create import record
    const importRecord = await prisma.transactionImport.create({
      data: {
        filename,
        account,
        fileFormat,
        transactions: {
          create: newTxns.map(t => ({
            date: t.date,
            amount: t.amount,
            description: t.description,
            reference: t.reference ?? null,
            memo: t.memo ?? null,
            account
          }))
        }
      },
      include: { transactions: true }
    });

    // Auto-reconcile new transactions
    const txIds = importRecord.transactions.map(t => t.id);
    const reconcileResult = await autoReconcileTransactions(txIds);

    res.json({
      success: true,
      importId: importRecord.id,
      imported: newTxns.length,
      duplicates: duplicateCount,
      autoMatched: reconcileResult.matched,
      needsReview: reconcileResult.unmatched
    });

  } catch (err: unknown) {
    console.error('Upload error:', err);
    const message = err instanceof Error ? err.message : 'Upload failed';
    res.status(500).json({ error: message });
  }
});

export { router as uploadRouter };
