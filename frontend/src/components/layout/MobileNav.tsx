import { useEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import {
  MoreHorizontal, Settings, Sun, Moon, Eye, EyeOff, LogOut, X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/contexts/AuthContext'
import { usePrivacy } from '@/contexts/PrivacyContext'
import { useTheme } from '@/hooks/useTheme'
import { MOBILE_PRIMARY, MOBILE_SECONDARY } from './nav'

// ─── Bottom tab bar (phones / small tablets) ──────────────────────────────────
// Rendered in normal flow at the bottom of the app shell's flex column, not
// position:fixed — so it never overlaps content and the scroll container above
// it stays the same height as the visible viewport.
export function MobileNav() {
  const [moreOpen, setMoreOpen] = useState(false)
  const { pathname } = useLocation()

  // Close the sheet whenever navigation happens (tap on a tile, back button)
  useEffect(() => { setMoreOpen(false) }, [pathname])

  // "More" lights up when the current screen lives inside the sheet
  const onPrimary = MOBILE_PRIMARY.some(i => i.exact ? pathname === i.to : pathname.startsWith(i.to))
  const moreActive = !onPrimary

  return (
    <>
      <nav
        aria-label="Primary"
        className="lg:hidden shrink-0 bg-white dark:bg-gray-900 border-t border-border pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-14">
          {MOBILE_PRIMARY.map(({ to, label, icon: Icon, exact }) => (
            <NavLink
              key={to}
              to={to}
              end={exact}
              className={({ isActive }) => cn(
                'flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors',
                isActive ? 'text-primary' : 'text-muted-foreground',
              )}
            >
              {({ isActive }) => (
                <>
                  <Icon className={cn('w-5 h-5', isActive && 'stroke-[2.25]')} />
                  {label}
                </>
              )}
            </NavLink>
          ))}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            className={cn(
              'flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors',
              moreActive ? 'text-primary' : 'text-muted-foreground',
            )}
          >
            <MoreHorizontal className={cn('w-5 h-5', moreActive && 'stroke-[2.25]')} />
            More
          </button>
        </div>
      </nav>

      {moreOpen && <MoreSheet onClose={() => setMoreOpen(false)} />}
    </>
  )
}

// ─── "More" bottom sheet ──────────────────────────────────────────────────────
function MoreSheet({ onClose }: { onClose: () => void }) {
  const { dark, toggle: toggleTheme } = useTheme()
  const { private: isPrivate, toggle: togglePrivacy } = usePrivacy()
  const { logout } = useAuth()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="lg:hidden fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="More">
      {/* Scrim */}
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-black/40 sheet-scrim-in"
      />

      {/* Panel */}
      <div className="absolute inset-x-0 bottom-0 bg-white dark:bg-gray-900 rounded-t-2xl shadow-2xl pb-[env(safe-area-inset-bottom)] sheet-in">
        {/* Grab handle + close */}
        <div className="flex items-center justify-between px-4 pt-3 pb-1">
          <div className="w-10 h-1 rounded-full bg-border mx-auto absolute left-1/2 -translate-x-1/2 top-2" />
          <span className="text-sm font-semibold text-foreground">More</span>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 -mr-1 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Destinations */}
        <div className="grid grid-cols-3 gap-2 px-4 py-3 max-h-[55dvh] overflow-y-auto">
          {MOBILE_SECONDARY.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) => cn(
                'flex flex-col items-center justify-center gap-1.5 h-20 rounded-xl text-xs font-medium transition-colors',
                isActive
                  ? 'bg-primary text-white'
                  : 'bg-muted/60 text-foreground active:bg-muted',
              )}
            >
              <Icon className="w-5 h-5" />
              {label}
            </NavLink>
          ))}
          <NavLink
            to="/settings"
            className={({ isActive }) => cn(
              'col-span-3 flex items-center justify-center gap-2 h-12 rounded-xl text-xs font-medium transition-colors',
              isActive
                ? 'bg-primary text-white'
                : 'bg-muted/60 text-foreground active:bg-muted',
            )}
          >
            <Settings className="w-4 h-4" />
            Settings
          </NavLink>
        </div>

        {/* Utilities */}
        <div className="flex items-center gap-2 px-4 py-3 border-t border-border">
          <UtilityButton onClick={toggleTheme} label={dark ? 'Light mode' : 'Dark mode'}>
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </UtilityButton>
          <UtilityButton
            onClick={togglePrivacy}
            label={isPrivate ? 'Show amounts' : 'Hide amounts'}
            active={isPrivate}
          >
            {isPrivate ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </UtilityButton>
          <button
            type="button"
            onClick={logout}
            className="ml-auto flex items-center gap-1.5 px-2.5 h-10 rounded-lg text-xs font-medium whitespace-nowrap text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  )
}

function UtilityButton({
  onClick, label, active, children,
}: { onClick: () => void; label: string; active?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex items-center gap-1.5 px-2.5 h-10 rounded-lg text-xs font-medium whitespace-nowrap transition-colors',
        active
          ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'
          : 'bg-muted/60 text-foreground active:bg-muted',
      )}
    >
      {children}
      {label}
    </button>
  )
}
