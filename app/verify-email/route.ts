import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { checkEmailPath, verificationAuth } from "../../lib/email-verification";
import { getSession } from "../../lib/session";
import { authSiteSettings } from "../../lib/supabase-config";

export async function GET(request: Request) {
  const settings = authSiteSettings();
  if (!settings) redirect("/sign-in");

  const tokenHash = new URL(request.url).searchParams.get("token_hash");
  let destination = `${checkEmailPath}?link=invalid`;
  if (tokenHash && /^[a-zA-Z0-9_-]{16,200}$/.test(tokenHash)) {
    const auth = verificationAuth(settings);
    const { data, error } = await auth.verifyOtp({ type: "signup", token_hash: tokenHash });
    if (!error && data.user?.email_confirmed_at) {
      if (data.session) await auth.signOut({ scope: "local" });
      destination = await getSession() ? "/?email=verified" : "/sign-in?email=verified";
    }
  }

  const response = NextResponse.redirect(new URL(destination, settings.origin));
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
