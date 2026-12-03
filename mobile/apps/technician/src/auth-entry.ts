export type AuthEntryState = "loading" | "anonymous" | "ready";

export function technicianLoginDisabled(
  enabled: boolean,
  state: AuthEntryState,
  email: string,
  password: string,
) {
  return !enabled || state === "loading" || !email.trim() || !password;
}

export function technicianSocialLoginDisabled(
  enabled: boolean,
  state: AuthEntryState,
) {
  return !enabled || state === "loading";
}
