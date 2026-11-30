import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseSettings } from "./lib/supabase-config";

export async function proxy(request: NextRequest) {
  const settings = supabaseSettings();
  if (!settings) return NextResponse.next();

  let response = NextResponse.next({ request });
  const client = createServerClient(settings.url, settings.key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (changes, headers) => {
        for (const { name, value } of changes) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of changes) response.cookies.set(name, value, options);
        for (const [name, value] of Object.entries(headers ?? {})) response.headers.set(name, value);
      },
    },
  });
  await client.auth.getClaims();
  return response;
}

export const config = { matcher: ["/", "/sign-in", "/sign-up", "/verify-email", "/manage", "/jobs/:path*", "/api/portal"] };
