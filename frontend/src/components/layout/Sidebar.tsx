import { NavLink } from 'react-router-dom'
import { DollarSign, Settings, Sun, Moon, LogOut, Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/contexts/AuthContext'
import { usePrivacy } from '@/contexts/PrivacyContext'
import { useTheme } from '@/hooks/useTheme'
import { NAV_ITEMS } from './nav'
import { useQuery } from '@tanstack/react-query'
import { setupApi } from '@/lib/api'

// ─── Sidebar ──────────────────────────────────────────────────────────────────
export function Sidebar() {
  const { dark, toggle } = useTheme()
  const { logout } = useAuth()
  const { private: isPrivate, toggle: togglePrivacy } = usePrivacy()
  const { data: onboarding } = useQuery({ queryKey: ['onboarding'], queryFn: setupApi.onboarding, staleTime: Infinity })

  return (
    <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-white dark:bg-gray-900 border-r border-border">

      {/* Logo */}
      <div className="p-6 border-b border-border">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center shadow-sm">
            <DollarSign className="w-5 h-5 text-white" />
          </div>
          <div>
            <p className="font-semibold text-foreground text-sm leading-none">Budget Manager</p>
            <p className="text-xs text-muted-foreground mt-0.5 truncate max-w-[10rem]">{onboarding?.householdName || 'Family Finance Hub'}</p>
          </div>
        </div>
      </div>

      {/* Main nav */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map(({ to, label, icon: Icon, exact }) => (
          <NavLink
            key={to}
            to={to}
            end={exact}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150',
                isActive
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )
            }
          >
            <Icon className="w-4 h-4 flex-shrink-0" />
            {label}
          </NavLink>
        ))}
      </nav>

      {/* Bottom strip: Settings + theme toggle (left) | Logout (right) */}
      <div className="p-3 border-t border-border">
        <div className="flex items-center">
          {/* Settings */}
          <NavLink
            to="/settings"
            title="Settings"
            end={false}
            className={({ isActive }) =>
              cn(
                'flex items-center justify-center w-9 h-9 rounded-lg transition-all duration-150',
                isActive
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )
            }
          >
            <Settings className="w-4 h-4" />
          </NavLink>

          {/* Vertical separator */}
          <div className="w-px h-6 bg-border mx-2" />

          {/* Dark / light toggle */}
          <button
            onClick={toggle}
            title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="flex items-center justify-center w-9 h-9 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-all duration-150"
          >
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Privacy toggle */}
          <button
            onClick={togglePrivacy}
            title={isPrivate ? 'Show amounts' : 'Hide amounts'}
            className={cn(
              'flex items-center justify-center w-9 h-9 rounded-lg transition-all duration-150',
              isPrivate
                ? 'bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            {isPrivate ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>

          {/* Logout — pinned to the right to avoid mis-clicks near the theme toggle */}
          <button
            onClick={logout}
            title="Sign out"
            className="ml-auto flex items-center justify-center w-9 h-9 rounded-lg text-muted-foreground hover:bg-red-50 hover:text-red-500 transition-all duration-150"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

    </aside>
  )
}
