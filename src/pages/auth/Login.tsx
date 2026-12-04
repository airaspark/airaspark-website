import { useState, useEffect, useRef, type FormEvent, type ClipboardEvent, type KeyboardEvent } from "react";
import { getMultiFactorResolver, TotpMultiFactorGenerator, type MultiFactorError, type MultiFactorResolver } from "firebase/auth";
import { auth as firebaseAuth } from "@/firebase";
import { loginWithAuthenticatorCode, recoverySignIn } from "@/services/employeeLogin.service";
import { upsertUserFromAuth } from "@/services/user.service";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { motion } from "motion/react";
import {
  Mail,
  UserCircle,
  Chrome,
  ArrowRight,
  Eye,
  EyeOff,
} from "lucide-react";
import {
  signInWithGoogle,
  signInWithEmail,
  signInWithPortalId,
  setAuthPersistence,
} from "@/services/auth.service";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import { ROLE_DASHBOARD_PATHS } from "@/utils/constants";
import { emptyTotpDigits, enterTotpDigit, isFirebaseTotpChallenge, pasteTotpCode, totpBackspaceFocus } from "@/utils/totpCode";
import LoadingScreen from "@/components/ui/LoadingScreen";

type LoginTab = "email" | "login" | "authenticator" | "qr" | "recovery";

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, initialized, loading, refreshProfile } = useAuth();
  const toast = useToast();

  const [tab, setTab] = useState<LoginTab>("email");
  const [submitting, setSubmitting] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginId, setLoginId] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [authenticatorCode, setAuthenticatorCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [mfaResolver, setMfaResolver] = useState<MultiFactorResolver | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaMessage, setMfaMessage] = useState("");
  const [mfaDigits, setMfaDigits] = useState(emptyTotpDigits);
  const mfaInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [touchDevice] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 640px)").matches);

  const from =
    (location.state as { from?: { pathname: string } })?.from?.pathname ??
    null;

  useEffect(() => {
    if (!initialized || loading) return;

    if (user && user.role !== "pending") {
      const dest =
        from ??
        ROLE_DASHBOARD_PATHS[user.role as keyof typeof ROLE_DASHBOARD_PATHS];
      navigate(dest, { replace: true });
      return;
    }

    if (user && user.role === "pending") {
      navigate(from ?? "/link-account", { replace: true });
    }
  }, [user, initialized, loading, from, navigate]);

  useEffect(() => {
    if (mfaResolver) mfaInputRefs.current[0]?.focus();
  }, [mfaResolver]);

  if (!initialized || loading) {
    return <LoadingScreen message="Loading portal..." />;
  }

  if (user) {
    return <LoadingScreen message="Redirecting..." />;
  }

  function redirectAfterLogin(role: string) {
    const dest =
      from ??
      ROLE_DASHBOARD_PATHS[role as keyof typeof ROLE_DASHBOARD_PATHS] ??
      "/portal";
    navigate(dest, { replace: true });
  }

  function beginTotpChallenge(error: unknown): boolean {
    if (!isFirebaseTotpChallenge(error)) return false;
    setMfaMessage("");
    setMfaCode("");
    setMfaDigits(emptyTotpDigits());
    setMfaResolver(getMultiFactorResolver(firebaseAuth, error as MultiFactorError));
    return true;
  }

  async function handleTotpChallenge(event: FormEvent) {
    event.preventDefault();
    if (!mfaResolver) return;
    const factor = mfaResolver.hints.find((hint) => hint.factorId === TotpMultiFactorGenerator.FACTOR_ID);
    if (!factor) { setMfaMessage("This account does not have a supported TOTP factor."); return; }
    setSubmitting(true); setMfaMessage("");
    try {
      const assertion = TotpMultiFactorGenerator.assertionForSignIn(factor.uid, mfaCode.trim());
      const result = await mfaResolver.resolveSignIn(assertion);
      const profile = await upsertUserFromAuth(result.user.uid, { email: result.user.email, phone: result.user.phoneNumber, displayName: result.user.displayName, photoURL: result.user.photoURL });
      await refreshProfile();
      setMfaResolver(null);
      redirectAfterLogin(profile.role);
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
      setMfaMessage(code.includes("expired") ? "That authenticator code has expired. Enter the current six-digit code and try again." : code.includes("invalid-verification-code") || code.includes("invalid-argument") ? "That authenticator code is invalid or expired. Check the current six-digit code and try again." : error instanceof Error ? error.message : "The authenticator code was not accepted.");
      setMfaDigits(emptyTotpDigits()); setMfaCode(""); mfaInputRefs.current[0]?.focus();
    }
    finally { setSubmitting(false); }
  }

  async function handleGoogleLogin() {
    setSubmitting(true);
    try {
      const profile = await signInWithGoogle(rememberMe);
      await refreshProfile();
      toast.success("Signed in with Google");
      if (profile.role === "pending") {
        navigate(from ?? "/link-account", { replace: true });
      } else {
        redirectAfterLogin(profile.role);
      }
    } catch (err) {
      if (beginTotpChallenge(err)) return;
      toast.error(err instanceof Error ? err.message : "Google sign-in failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEmailLogin(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const profile = await signInWithEmail(email, password, rememberMe);
      await refreshProfile();
      toast.success("Welcome back!");
      if (profile.role === "pending") {
        navigate(from ?? "/link-account", { replace: true });
      } else {
        redirectAfterLogin(profile.role);
      }
    } catch (err) {
      if (beginTotpChallenge(err)) return;
      toast.error(err instanceof Error ? err.message : "Invalid email or password");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAuthenticatorCodeLogin(event: FormEvent) {
    event.preventDefault();
    if (!/^\d{6}$/.test(authenticatorCode)) {
      toast.error("Enter the six-digit code shown on your signed-in employee device.");
      return;
    }
    setSubmitting(true);
    try {
      await setAuthPersistence(rememberMe);
      const trustedRole = await loginWithAuthenticatorCode(authenticatorCode);
      await refreshProfile();
      toast.success("Welcome back!");
      redirectAfterLogin(trustedRole);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The Authenticator Code is invalid or expired.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecoveryLogin(event: FormEvent) {
    event.preventDefault(); setSubmitting(true);
    try { const profile=await recoverySignIn(loginId,loginPassword,recoveryCode); await refreshProfile(); toast.success("Recovery code accepted."); redirectAfterLogin(profile.role); }
    catch(error){toast.error(error instanceof Error?error.message:"Recovery sign-in failed.");}
    finally{setSubmitting(false);}
  }

  async function handleLoginId(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const profile = await signInWithPortalId(
        loginId,
        loginPassword,
        rememberMe
      );
      await refreshProfile();
      toast.success("Welcome back!");
      redirectAfterLogin(profile.role);
    } catch (err) {
      if (beginTotpChallenge(err)) return;
      if (err instanceof Error && err.message.toLowerCase().includes("authenticator mfa")) {
        setTab("recovery");
        toast.error(err.message);
        return;
      }
      if (err instanceof Error && err.message === "FIRST_LOGIN") {
        navigate("/staff/complete-profile");
        return;
      }
      toast.error(err instanceof Error ? err.message : "Login failed");
    } finally {
      setSubmitting(false);
    }
  }

  const tabClass = (t: LoginTab) =>
    `flex-1 py-2.5 text-xs sm:text-sm font-medium rounded-lg transition-all ${
      tab === t
        ? "bg-[var(--portal-accent)] text-white shadow-lg"
        : "text-[var(--portal-muted)] hover:text-[var(--portal-text)]"
    }`;

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className="portal-card p-6 sm:p-8"
    >
      <div className="mb-6">
        <h2 className="text-2xl font-display font-bold text-[var(--portal-text)]">
          {mfaResolver ? "Verify your sign-in" : "Sign In"}
        </h2>
        <p className="text-sm text-[var(--portal-muted)] mt-1">
          {mfaResolver ? "Enter the current six-digit code from your Firebase authenticator." : tab === "authenticator" ? "Enter the six-digit code from your AiraSpark™ Authenticator." : "Access your AiraSpark™ portal account"}
        </p>
      </div>

      {touchDevice && !mfaResolver && <button type="button" onClick={() => navigate("/employee/scan-login")} className="mb-5 w-full rounded-xl bg-[var(--portal-accent)] px-4 py-3 font-semibold text-white">Login QR</button>}

      {mfaResolver && <form onSubmit={handleTotpChallenge} className="space-y-5 rounded-xl border border-[var(--portal-border)] p-4 sm:p-6">
        <div><h3 className="text-lg font-semibold text-[var(--portal-text)]">AiraSpark™ Authenticator</h3><p className="mt-1 text-sm text-[var(--portal-muted)]">Enter your six-digit verification code.</p></div>
        <div className="flex justify-center gap-2 sm:gap-3" onPaste={(event:ClipboardEvent<HTMLDivElement>)=>{const next=pasteTotpCode(event.clipboardData.getData("text"));if(next){event.preventDefault();setMfaDigits(next);setMfaCode(next.join(""));mfaInputRefs.current[Math.min(next.filter(Boolean).length,5)]?.focus();}}}>
          {mfaDigits.map((digit,index)=><input key={index} ref={node=>{mfaInputRefs.current[index]=node;}} aria-label={`Verification digit ${index+1}`} value={digit} onChange={event=>{const result=enterTotpDigit(mfaDigits,index,event.target.value);setMfaDigits(result.digits);setMfaCode(result.digits.join(""));mfaInputRefs.current[result.focusIndex]?.focus();}} onKeyDown={(event:KeyboardEvent<HTMLInputElement>)=>{if(event.key==="Backspace"){const target=totpBackspaceFocus(mfaDigits,index);if(target!==index)mfaInputRefs.current[target]?.focus();}}} inputMode="numeric" autoComplete={index===0?"one-time-code":"off"} pattern="[0-9]?" maxLength={1} required className="h-12 w-10 rounded-lg border border-[var(--portal-border)] bg-[var(--portal-card)] text-center font-mono text-xl text-[var(--portal-text)] outline-none focus:border-[var(--portal-accent)] sm:h-14 sm:w-12"/>)}
        </div>
        {mfaMessage && <p role="alert" className="text-sm text-red-300">{mfaMessage}</p>}
        <button disabled={submitting || mfaCode.length !== 6} className="portal-btn-primary w-full">{submitting ? "Verifying…" : "Verify"}<ArrowRight className="h-4 w-4"/></button>
        <button type="button" onClick={() => { setMfaResolver(null); setMfaCode(""); }} className="w-full py-2 text-sm text-[var(--portal-muted)]">Cancel</button>
      </form>}
      {!mfaResolver && <>
      <button
        onClick={handleGoogleLogin}
        disabled={submitting}
        className="w-full flex items-center justify-center gap-3 py-3 rounded-xl border border-[var(--portal-border)] text-[var(--portal-text)] hover:border-[var(--portal-accent)]/50 hover:bg-[var(--portal-accent)]/5 transition-all mb-6 disabled:opacity-50"
      >
        <Chrome className="w-5 h-5" />
        Continue with Google
      </button>

      <div className="relative mb-6">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-[var(--portal-border)]" />
        </div>
        <div className="relative flex justify-center text-xs">
          <span className="px-3 bg-[var(--portal-card)] text-[var(--portal-muted)]">
            or sign in with
          </span>
        </div>
      </div>

      <div className="flex gap-1 overflow-x-auto p-1 rounded-xl bg-white/5 mb-6">
        <button className={tabClass("email")} onClick={() => setTab("email")}>
          <Mail className="w-3.5 h-3.5 inline mr-1" />
          Email
        </button>
        <button className={tabClass("login")} onClick={() => setTab("login")}><UserCircle className="w-3.5 h-3.5 inline mr-1" />Login ID</button>
        <button className={tabClass("authenticator")} onClick={() => setTab("authenticator")}>Authenticator Code</button>
        <button className={tabClass("qr")} onClick={() => navigate("/employee/scan-login")}>Login QR</button>
      </div>

      <label className="flex items-center gap-2 mb-4 cursor-pointer">
        <input
          type="checkbox"
          checked={rememberMe}
          onChange={(e) => setRememberMe(e.target.checked)}
          className="rounded accent-[#4C8DFF]"
        />
        <span className="text-sm text-[var(--portal-muted)]">Remember me</span>
      </label>

      {tab === "email" && (
        <form onSubmit={handleEmailLogin} className="space-y-4">
          <div>
            <label className="portal-label">Email</label>
            <div className="relative">

              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="portal-input pl-15"
                placeholder=""
              />
            </div>
          </div>
          <div>
            <label className="portal-label">Password</label>
            <div className="relative">

              <input
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="portal-input pl-20"
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-5 top-1/2 -translate-y-1/2 text-[var(--portal-muted)]"
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>
          <div className="text-right">
            <Link
              to="/forgot-password"
              className="text-sm text-[var(--portal-accent)] hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <button type="submit" disabled={submitting} className="portal-btn-primary w-full">
            Sign In
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      )}

      {tab === "authenticator" && <form onSubmit={handleAuthenticatorCodeLogin} className="space-y-4">
        <label className="block space-y-2"><span className="portal-label">Authenticator Code</span><input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={authenticatorCode} onChange={event => setAuthenticatorCode(event.target.value.replace(/\D/g, "").slice(0, 6))} className="portal-input text-center font-mono text-2xl tracking-[.45em]" aria-label="Six-digit Authenticator Code" placeholder="000000" /></label>
        <button type="submit" disabled={submitting || authenticatorCode.length !== 6} className="portal-btn-primary w-full disabled:opacity-50">{submitting ? "Verifying…" : "Sign In"}<ArrowRight className="w-4 h-4" /></button>
      </form>}

      {tab === "login" && (
        <form onSubmit={handleLoginId} className="space-y-4">
          <div>
            <label className="portal-label">Login ID</label>
            <input
              type="text"
              required
              value={loginId}
              onChange={(e) => setLoginId(e.target.value.toUpperCase())}
              className="portal-input font-mono"
              placeholder="Enter your Login ID"
            />
          </div>

 <div>
  <label className="portal-label">Password</label>

  <div className="relative">

    <input
      type={showLoginPassword ? "text" : "password"}
      required
      value={loginPassword}
      onChange={(e) => setLoginPassword(e.target.value)}
      className="portal-input  pr-15"
      placeholder="••••••••"
    />

    <button
      type="button"
      onClick={() => setShowLoginPassword(!showLoginPassword)}
      className="absolute right-5 top-1/2 -translate-y-1/2 text-[var(--portal-muted)] hover:text-white"
    >
      {showLoginPassword ? (
        <EyeOff className="w-5 h-5" />
      ) : (
        <Eye className="w-5 h-5" />
      )}
    </button>
  </div>
</div>
          <button type="submit" disabled={submitting} className="portal-btn-primary w-full">
            Sign In
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      )}

      {tab === "recovery" && <form onSubmit={handleRecoveryLogin} className="space-y-4"><p className="text-sm text-[var(--portal-muted)]">Use one unused recovery code after your portal password.</p><label className="block"><span className="portal-label">Login ID</span><input value={loginId} onChange={e=>setLoginId(e.target.value.toUpperCase())} required className="portal-input font-mono" placeholder="ADM-… or STF-…"/></label><label className="block"><span className="portal-label">Password</span><input type="password" value={loginPassword} onChange={e=>setLoginPassword(e.target.value)} required className="portal-input"/></label><label className="block"><span className="portal-label">Recovery code</span><input value={recoveryCode} onChange={e=>setRecoveryCode(e.target.value.toUpperCase())} required autoComplete="one-time-code" className="portal-input font-mono tracking-widest" placeholder="20-character code"/></label><button disabled={submitting} className="portal-btn-primary w-full">{submitting?"Verifying…":"Use recovery code"}<ArrowRight className="h-4 w-4"/></button></form>}
      {tab === "login" && <button type="button" onClick={()=>setTab("recovery")} className="mt-3 w-full text-center text-xs text-[var(--portal-accent)] underline">Use a recovery code</button>}
      </>}
      <p className="mt-6 text-center text-sm text-[var(--portal-muted)]">
        Need help?{" "}
        <a
          href="mailto:contact@airaspark.com"
          className="text-[var(--portal-accent)] hover:underline"
        >
          contact@airaspark.com
        </a>
      </p>
    </motion.div>
  );
}
