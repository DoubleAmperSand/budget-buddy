import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { Toaster } from 'sonner'
import { AuthProvider } from './contexts/AuthContext'
import { PrivacyProvider } from './contexts/PrivacyContext'
import App from './App'
import './index.css'
import { registerSW } from 'virtual:pwa-register'

// Service worker: enables "Add to Home Screen" as a standalone app. With
// registerType 'autoUpdate' a new build is picked up silently on next launch.
registerSW({ immediate: true })

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 2,
      retry: 1,
    },
  },
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <PrivacyProvider>
            <App />
            <Toaster richColors position="top-right" />
          </PrivacyProvider>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
)
