import { PortalError } from "./portal-errors";

export function field(form: FormData, name: string, max: number, label: string, required = true) {
  const value = form.get(name);
  const text = typeof value === "string" ? value.trim() : "";
  if ((required && !text) || text.length > max) throw new PortalError(400, `Enter a valid ${label}.`);
  return text;
}

export function emailFrom(form: FormData) {
  const email = field(form, "email", 254, "email address").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new PortalError(400, "Enter a valid email address.");
  return email;
}

export function passwordFrom(form: FormData) {
  const password = form.get("password");
  if (typeof password !== "string" || password.length < 12 || password.length > 200 || !password.trim()) {
    throw new PortalError(400, "Choose a password with 12 to 200 characters.");
  }
  return password;
}

export function credentialsFrom(form: FormData) {
  return { email: emailFrom(form), name: field(form, "name", 100, "name"), password: passwordFrom(form) };
}
