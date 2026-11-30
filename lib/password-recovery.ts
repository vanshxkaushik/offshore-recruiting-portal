import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { AuthSiteSettings } from "./supabase-config";

export const recoveryPath = "/reset-password";
const recoveryCookie = "shortlist-recovery";

function isSessionCookie(name: string) {
  return name === recoveryCookie || name.startsWith(`${recoveryCookie}.`);
}

export async function recoveryClient(settings: AuthSiteSettings, requestingReset = false) {
  const jar = await cookies();
  const verifierWrites = requestingReset ? new Set<string>() : undefined;
  const cookieOptions = { path: recoveryPath, httpOnly: true, sameSite: "lax" as const, secure: settings.secure };
  const client = createServerClient(settings.url, settings.key, {
    cookieOptions: { name: recoveryCookie, ...cookieOptions },
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (changes) => {
        try {
          for (const { name, value, options } of changes) {
            // Keep Supabase's verifier cleanup from exposing the email request result through Set-Cookie.
            if (verifierWrites?.has(name)) continue;
            if (options.maxAge !== 0) verifierWrites?.add(name);
            const maxAge = options.maxAge === 0 ? 0 : (isSessionCookie(name) ? 15 : 60) * 60;
            jar.set(name, value, { ...options, maxAge });
          }
        } catch { /* Server components can read cookies. Actions and route handlers can write them. */ }
      },
    },
  });
  return {
    auth: client.auth,
    clearSession: () => {
      for (const { name } of jar.getAll()) {
        if (isSessionCookie(name)) jar.set(name, "", { ...cookieOptions, maxAge: 0 });
      }
    },
  };
}
