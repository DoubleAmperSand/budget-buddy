import { Router, Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { getSetting, setSetting } from './settings';

const router = Router();
const prisma = new PrismaClient();

export type AccountType = 'income' | 'transaction' | 'budget' | 'savings'

export interface BankAccount {
  id: string
  label: string
  color: string
  accountType: AccountType
}

// Generic starting point for a brand-new household. The setup wizard lets the
// user rename / remove / add before anything is saved; once saved, the list
// lives in the BANK_ACCOUNTS setting and these are never used again.
export const DEFAULT_ACCOUNTS: BankAccount[] = [
  { id: 'income',      label: 'Income',       color: 'blue',   accountType: 'income'      },
  { id: 'everyday',    label: 'Everyday',     color: 'indigo', accountType: 'transaction' },
  { id: 'bills',       label: 'Bills',        color: 'emerald',accountType: 'transaction' },
  { id: 'credit_card', label: 'Credit card',  color: 'amber',  accountType: 'transaction' },
  { id: 'savings',     label: 'Savings',      color: 'purple', accountType: 'savings'     },
]

export const ACCOUNT_TYPES: AccountType[] = ['income', 'transaction', 'budget', 'savings']

// Normalise stored accounts from older versions:
//  - the isTransactionAccount boolean became accountType
//  - "income" used to be a 'budget' account recognised by its id; it is now
//    its own type so any account can be the income account
function migrate(raw: unknown[]): BankAccount[] {
  return raw.map((a: unknown) => {
    const acc = a as Record<string, unknown>
    let accountType = acc.accountType as AccountType | undefined
    if (!accountType) {
      if (acc.id === 'savings' || acc.id === 'kiwisaver') accountType = 'savings'
      else if (acc.isTransactionAccount) accountType = 'transaction'
      else accountType = 'budget'
    }
    if (acc.id === 'income' && accountType === 'budget') accountType = 'income'
    const { isTransactionAccount: _, ...rest } = acc
    return { ...rest, accountType } as unknown as BankAccount
  })
}

export async function getAccounts(): Promise<BankAccount[]> {
  const json = await getSetting('BANK_ACCOUNTS')
  if (!json) return DEFAULT_ACCOUNTS
  try {
    const parsed = JSON.parse(json)
    return migrate(Array.isArray(parsed) ? parsed : [])
  } catch {
    return DEFAULT_ACCOUNTS
  }
}

// GET /api/accounts
router.get('/', async (_req: Request, res: Response) => {
  try {
    res.json(await getAccounts())
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch accounts' })
  }
})

// POST /api/accounts
router.post('/', async (req: Request, res: Response) => {
  try {
    const { id, label, color, accountType } = req.body as BankAccount
    if (!id?.trim() || !label?.trim()) {
      return res.status(400).json({ error: 'id and label are required' })
    }
    if (!/^[a-z0-9_]+$/.test(id)) {
      return res.status(400).json({ error: 'id must contain only lowercase letters, numbers and underscores' })
    }
    if (!ACCOUNT_TYPES.includes(accountType)) {
      return res.status(400).json({ error: `accountType must be one of ${ACCOUNT_TYPES.join(', ')}` })
    }

    const accounts = await getAccounts()
    if (accounts.some(a => a.id === id)) {
      return res.status(409).json({ error: `Account with id "${id}" already exists` })
    }

    const newAccount: BankAccount = {
      id: id.trim(),
      label: label.trim(),
      color: color ?? 'blue',
      accountType,
    }

    accounts.push(newAccount)
    await setSetting('BANK_ACCOUNTS', JSON.stringify(accounts))
    res.json(newAccount)
  } catch (err) {
    res.status(500).json({ error: 'Failed to create account' })
  }
})

// PATCH /api/accounts/:id — update label, color, or accountType
router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string
    const { label, color, accountType } = req.body as Partial<BankAccount>

    const accounts = await getAccounts()
    const idx = accounts.findIndex(a => a.id === id)
    if (idx === -1) return res.status(404).json({ error: 'Account not found' })

    if (label !== undefined) accounts[idx].label = label.trim()
    if (color !== undefined) accounts[idx].color = color
    if (accountType !== undefined) {
      if (!ACCOUNT_TYPES.includes(accountType)) {
        return res.status(400).json({ error: `accountType must be one of ${ACCOUNT_TYPES.join(', ')}` })
      }
      accounts[idx].accountType = accountType
    }

    await setSetting('BANK_ACCOUNTS', JSON.stringify(accounts))
    res.json(accounts[idx])
  } catch (err) {
    res.status(500).json({ error: 'Failed to update account' })
  }
})

// PUT /api/accounts/reorder — replace the full ordered list
router.put('/reorder', async (req: Request, res: Response) => {
  try {
    const { accounts } = req.body as { accounts: BankAccount[] }
    if (!Array.isArray(accounts)) {
      return res.status(400).json({ error: 'accounts array required' })
    }
    await setSetting('BANK_ACCOUNTS', JSON.stringify(accounts))
    res.json(accounts)
  } catch (err) {
    res.status(500).json({ error: 'Failed to reorder accounts' })
  }
})

// DELETE /api/accounts/:id
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string

    const txCount = await prisma.transaction.count({ where: { account: id } })
    if (txCount > 0) {
      return res.status(409).json({
        error: `Cannot delete — account has ${txCount} transaction${txCount !== 1 ? 's' : ''}. Delete the import batch first.`
      })
    }

    const catCount = await prisma.budgetCategory.count({ where: { account: id, isActive: true } })
    if (catCount > 0) {
      return res.status(409).json({
        error: `Cannot delete — account has ${catCount} active budget categor${catCount !== 1 ? 'ies' : 'y'}. Remove them first.`
      })
    }

    const accounts = await getAccounts()
    const filtered = accounts.filter(a => a.id !== id)
    if (filtered.length === accounts.length) {
      return res.status(404).json({ error: 'Account not found' })
    }

    await setSetting('BANK_ACCOUNTS', JSON.stringify(filtered))
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete account' })
  }
})

export { router as accountsRouter }
