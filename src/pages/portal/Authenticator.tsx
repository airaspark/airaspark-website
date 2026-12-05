import { useCallback, useEffect, useRef, useState } from "react";
import type { MultiFactorInfo } from "firebase/auth";
import { createEmployeeRecoveryCodes } from "@/services/employee.service";
import { issueAuthenticatorCode } from "@/services/employeeLogin.service";
import { listTotpFactors } from "@/services/totp.service";
import { useAuthContext } from "@/contexts/AuthContext";

export default function Authenticator() {
  const { user } = useAuthContext();
  const isCustomer = user?.role === "customer";
  const [code, setCode] = useState("");
  const [expiresAt, setExpiresAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [factors, setFactors] = useState<MultiFactorInfo[]>([]);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const refreshing = useRef(false);
  const remaining = Math.max(0, Math.ceil((expiresAt - now) / 1000));

  const refreshCode = useCallback(async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await issueAuthenticatorCode();
      setCode(result.code);
      setExpiresAt(result.expiresAt);
      setNow(Date.now());
    } catch (cause) {
      setCode("");
      setExpiresAt(0);
      setError(cause instanceof Error ? cause.message : "Could not generate a code. Sign in again and retry.");
    } finally {
      refreshing.current = false;
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void refreshCode();
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [refreshCode]);

  useEffect(() => {
    if (expiresAt > 0 && remaining === 0) {
      setCode("");
      void refreshCode();
    }
  }, [expiresAt, remaining, refreshCode]);

  useEffect(() => {
    void listTotpFactors().then(setFactors).catch(() => setFactors([]));
  }, []);

  async function generateRecoveryCodes() {
    setRecoveryBusy(true);
    setRecoveryMessage("");
    try {
      setRecoveryCodes(await createEmployeeRecoveryCodes());
    } catch (cause) {
      setRecoveryMessage(cause instanceof Error ? cause.message : "Could not generate recovery codes.");
    } finally {
      setRecoveryBusy(false);
    }
  }

  return <section className="mx-auto max-w-3xl space-y-6 text-[var(--portal-text)]">
    <header>
      <h1 className="text-3xl font-bold">AiraSpark™ Authenticator</h1>
      <p className="mt-2 text-sm text-[var(--portal-muted)]">Your signed-in account can generate a six-digit code. Each code expires after 20 seconds.</p>
    </header>

    <div className="portal-card rounded-2xl p-6 sm:p-8">
      <div className="text-center">
        <h2 className="text-lg font-semibold">Authenticator Code</h2>
        <p className="mt-2 text-sm text-[var(--portal-muted)]">Enter this code in the Authenticator Code option on the sign-in page.</p>
        <div aria-live="polite" aria-label={code ? `Authenticator Code ${code}` : "Authenticator Code unavailable"} className="mt-7 rounded-2xl border border-[var(--portal-border)] bg-black/15 px-4 py-7">
          <p className="font-mono text-4xl font-bold tracking-[.32em] sm:text-5xl" aria-hidden="true">{code || (busy ? "······" : "------")}</p>
          {code && <p className="mt-4 text-sm text-[var(--portal-muted)]">Refreshes in <span className="font-semibold tabular-nums text-[var(--portal-text)]">{remaining}s</span></p>}
          {!code && !busy && <p className="mt-4 text-sm text-[var(--portal-muted)]">No active code</p>}
        </div>
      </div>
      {error && <p role="alert" className="mt-5 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-200">{error}</p>}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
        <button type="button" disabled={busy || remaining > 0} onClick={() => void refreshCode()} className="rounded-xl bg-[var(--portal-accent)] px-5 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Generating…" : "Generate code"}</button>
      </div>
      <p className="mt-5 text-center text-xs leading-5 text-[var(--portal-muted)]">Keep this code private. It is bound to your active account session, expires automatically, and can be accepted once.</p>
    </div>

    {!isCustomer && factors.length > 0 && <div className="portal-card rounded-2xl p-6">
      <h2 className="font-semibold">Firebase authenticator recovery</h2>
      <p className="mt-2 text-sm text-[var(--portal-muted)]">Firebase TOTP is a separate sign-in factor. The code above is generated from this authenticated session and is not a Firebase TOTP code.</p>
      <p className="mt-2 text-xs text-[var(--portal-muted)]">Firebase TOTP is enrolled on this account. Recovery codes are shown once and replace the prior set.</p>
      <button type="button" disabled={recoveryBusy} onClick={() => void generateRecoveryCodes()} className="mt-4 rounded-xl border border-[var(--portal-border)] px-4 py-2.5 text-sm disabled:opacity-50">{recoveryBusy ? "Generating…" : "Generate recovery codes"}</button>
      {recoveryMessage && <p role="alert" className="mt-3 text-sm text-amber-200">{recoveryMessage}</p>}
      {recoveryCodes.length > 0 && <div className="mt-4 rounded-xl border border-amber-400/30 bg-amber-500/10 p-4"><p className="text-sm text-amber-100">Save these now. They are shown once and stored only as salted hashes.</p><div className="mt-3 grid grid-cols-2 gap-2 font-mono text-sm">{recoveryCodes.map(value => <code key={value} className="rounded bg-black/20 p-2">{value}</code>)}</div><button type="button" onClick={() => setRecoveryCodes([])} className="mt-4 text-sm text-amber-100 underline">I saved these codes</button></div>}
    </div>}
  </section>;
}
