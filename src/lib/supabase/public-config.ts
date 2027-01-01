export function getSupabasePublicConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!url || !key) {
    // During production builds without Supabase env vars (e.g. CI),
    // return a placeholder config so the build doesn't fail. At runtime,
    // the env vars are set and the real config is used.
    if (process.env.NEXT_PHASE?.includes('production-build')) {
      return { url: 'https://placeholder.supabase.co', key: 'placeholder' }
    }
    return null
  }

  return { url, key }
}
