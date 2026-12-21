import { useSyncExternalStore, useCallback } from 'react'

// Theme state lives on <html class="dark">, which index.html sets before React
// hydrates (from localStorage, falling back to prefers-color-scheme). Treating
// the DOM class as the source of truth means every component that calls
// useTheme() — desktop sidebar, mobile sheet — sees the same value, and we
// never clobber the pre-hydration choice with a stale default.

type Listener = () => void
const listeners = new Set<Listener>()

const THEME_COLOR: Record<'light' | 'dark', string> = {
  light: '#ffffff', // matches the header
  dark: '#111827',  // gray-900, matches the dark header/sidebar
}

function readDark(): boolean {
  return document.documentElement.classList.contains('dark')
}

function applyDark(dark: boolean) {
  document.documentElement.classList.toggle('dark', dark)
  // Keep the PWA status bar / title bar in step with the app chrome
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', THEME_COLOR[dark ? 'dark' : 'light'])
  try {
    localStorage.setItem('theme', dark ? 'dark' : 'light')
  } catch {
    // storage unavailable — theme still applies for this session
  }
  listeners.forEach(l => l())
}

function subscribe(l: Listener) {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

export function useTheme() {
  const dark = useSyncExternalStore(subscribe, readDark, () => false)
  const toggle = useCallback(() => applyDark(!readDark()), [])
  return { dark, toggle }
}
