export function supabaseSettings() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return url && key ? { url, key } : null;
}

export function localStoreEnabled() {
  return !process.env.VERCEL && !process.env.NEXT_PUBLIC_SUPABASE_URL && !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
}

export function authSiteSettings() {
  const supabase = supabaseSettings();
  const origin = URL.parse(process.env.SHORTLIST_SITE_URL ?? "");
  if (!supabase || !origin || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) return null;
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
  if (origin.protocol !== "https:" && !(origin.protocol === "http:" && loopback)) return null;
  return { ...supabase, origin: origin.origin, secure: origin.protocol === "https:" };
}

export type AuthSiteSettings = NonNullable<ReturnType<typeof authSiteSettings>>;
