import { createBrowserClient } from '@supabase/ssr'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getSupabasePublicConfig } from './public-config'

// Singleton instance — one client shared across the whole browser session.
// Creating multiple clients causes auth-lock contention ("Lock was released
// because another request stole it") and intermittent fetch failures.
let browserClient: SupabaseClient | undefined

export function createClient() {
  if (browserClient) return browserClient

  const config = getSupabasePublicConfig()
  if (!config) throw new Error('Supabase public configuration is missing.')

  browserClient = createBrowserClient(
    config.url,
    config.key
  )

  return browserClient
}
