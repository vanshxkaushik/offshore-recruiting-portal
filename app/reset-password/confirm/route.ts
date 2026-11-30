import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { recoveryClient, recoveryPath } from "../../../lib/password-recovery";
import { authSiteSettings } from "../../../lib/supabase-config";

export async function GET(request: Request) {
  const settings = authSiteSettings();
  if (!settings) redirect("/sign-in");

  const params = new URL(request.url).searchParams;
  const code = params.get("code");
  let destination = `${recoveryPath}?link=invalid`;
  if (code && !params.has("error")) {
    const { auth } = await recoveryClient(settings);
    const { data, error } = await auth.exchangeCodeForSession(code);
    if (!error && data.session) destination = `${recoveryPath}/update`;
  }

  const response = NextResponse.redirect(new URL(destination, settings.origin));
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
