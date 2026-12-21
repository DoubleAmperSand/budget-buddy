import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { budgetApi } from '@/lib/api'
import { MONTHS, MONTHS_SHORT } from '@/lib/utils'

interface HeaderProps {
  title: string
  subtitle?: string
  year: number
  month: number
  onYearChange: (y: number) => void
  onMonthChange: (m: number) => void
}

export function Header({ title, subtitle, year, month, onYearChange, onMonthChange }: HeaderProps) {
  const [open, setOpen] = useState<'month' | 'year' | null>(null)
  const pickersRef = useRef<HTMLDivElement>(null)

  const { data: years = [] } = useQuery({
    queryKey: ['budget-years'],
    queryFn: budgetApi.getYears,
  })

  // Close on outside tap — essential on touch, where there's no hover-away
  useEffect(() => {
    if (!open) return
    const handler = (e: PointerEvent) => {
      if (pickersRef.current && !pickersRef.current.contains(e.target as Node)) setOpen(null)
    }
    document.addEventListener('pointerdown', handler)
    return () => document.removeEventListener('pointerdown', handler)
  }, [open])

  return (
    <header className="shrink-0 bg-white dark:bg-gray-900 border-b border-border px-4 py-3 lg:px-8 lg:py-5 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-lg lg:text-xl font-semibold text-foreground truncate">{title}</h1>
        {subtitle && <p className="hidden lg:block text-sm text-muted-foreground mt-0.5">{subtitle}</p>}
      </div>

      <div ref={pickersRef} className="flex items-center gap-2 lg:gap-3 shrink-0">
        {/* Month picker */}
        <div className="relative">
          <button
            onClick={() => setOpen(open === 'month' ? null : 'month')}
            className="flex items-center gap-1.5 lg:gap-2 px-3 py-1.5 lg:px-4 lg:py-2 bg-muted rounded-lg text-sm font-medium hover:bg-muted/80 transition-colors"
          >
            <span className="lg:hidden">{MONTHS_SHORT[month - 1]}</span>
            <span className="hidden lg:inline">{MONTHS[month - 1]}</span>
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          </button>
          {open === 'month' && (
            <div className="absolute right-0 top-full mt-1 bg-white dark:bg-gray-900 border border-border rounded-xl shadow-lg z-50 p-1 min-w-[160px] max-h-[60dvh] overflow-y-auto">
              {MONTHS.map((m, i) => (
                <button
                  key={m}
                  onClick={() => { onMonthChange(i + 1); setOpen(null) }}
                  className={`w-full text-left px-3 py-2 text-sm rounded-lg transition-colors ${
                    month === i + 1
                      ? 'bg-primary text-white'
                      : 'hover:bg-muted text-foreground'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Year picker */}
        <div className="relative">
          <button
            onClick={() => setOpen(open === 'year' ? null : 'year')}
            className="flex items-center gap-1.5 lg:gap-2 px-3 py-1.5 lg:px-4 lg:py-2 bg-muted rounded-lg text-sm font-medium hover:bg-muted/80 transition-colors"
          >
            {year}
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          </button>
          {open === 'year' && (
            <div className="absolute right-0 top-full mt-1 bg-white dark:bg-gray-900 border border-border rounded-xl shadow-lg z-50 p-1 min-w-[100px]">
              {(years as { year: number }[]).map((y) => (
                <button
                  key={y.year}
                  onClick={() => { onYearChange(y.year); setOpen(null) }}
                  className={`w-full text-left px-3 py-2 text-sm rounded-lg transition-colors ${
                    year === y.year
                      ? 'bg-primary text-white'
                      : 'hover:bg-muted text-foreground'
                  }`}
                >
                  {y.year}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
