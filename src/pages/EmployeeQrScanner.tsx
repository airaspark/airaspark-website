import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BrowserQRCodeReader, type IScannerControls } from "@zxing/browser";
import { checkPhysicalCardReference, loginWithEmployeeQr } from "@/services/employee.service";
import { auth } from "@/firebase";
import { upsertUserFromAuth } from "@/services/user.service";
import { useAuth } from "@/hooks/useAuth";
import { ROLE_DASHBOARD_PATHS } from "@/utils/constants";
import { parseEmployeeLoginQr } from "@/utils/employeeLoginQr";

type CameraDiagnostics = {
  permission: string;
  stream: string;
  trackCount: number;
  trackReadyState: string;
  videoPlayback: string;
  videoDimensions: string;
  decoder: string;
};

const emptyDiagnostics: CameraDiagnostics = {
  permission: "unknown", stream: "not started", trackCount: 0,
  trackReadyState: "none", videoPlayback: "paused", videoDimensions: "0 × 0",
  decoder: "idle",
};

function cardReferenceFrom(raw: string): string | null {
  try {
    const url = new URL(raw.trim(), window.location.origin);
    if (url.origin !== window.location.origin && url.protocol !== "https:") return null;
    return url.pathname.match(/^\/employee\/scan\/([a-f0-9-]{36})\/?$/i)?.[1] ?? null;
  } catch {
    return null;
  }
}

function errorName(cause: unknown): string {
  return cause && typeof cause === "object" && "name" in cause ? String(cause.name) : "";
}

function cameraError(cause: unknown): string {
  const name = errorName(cause);
  if (!window.isSecureContext) return "Camera access requires HTTPS. Open this site using its HTTPS address.";
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") return "Camera permission was denied or blocked. Allow camera access for this site in iPhone Settings → Safari → Camera, then reload the page.";
  if (name === "NotFoundError" || name === "DevicesNotFoundError") return "No usable camera was found. Try another device or paste the card QR link below.";
  if (name === "NotReadableError" || name === "TrackStartError") return "The camera is busy or unavailable. Close other camera apps, then try again.";
  if (name === "PreviewUnavailable") return "The camera started but Safari did not produce a video preview. Close other camera apps, reload this page, and try again.";
  if (name === "PlaybackBlocked") return "Safari blocked video playback. Tap Start camera again and allow playback when prompted.";
  return cause instanceof Error ? `Could not start the camera: ${cause.message}` : "Could not start the camera. Check browser support and site permissions, or paste the card QR link below.";
}

function waitForVideo(video: HTMLVideoElement, stream: MediaStream, timeoutMs = 9000): Promise<void> {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (error?: Error) => {
      if (done) return;
      done = true;
      window.clearTimeout(timeout);
      video.removeEventListener("loadedmetadata", check);
      video.removeEventListener("loadeddata", check);
      video.removeEventListener("canplay", check);
      video.removeEventListener("playing", check);
      stream.getTracks().forEach(track => track.removeEventListener("ended", check));
      if (error) reject(error); else resolve();
    };
    const check = () => {
      const liveTracks = stream.getVideoTracks().filter(track => track.readyState === "live" && track.enabled);
      if (!liveTracks.length) return finish(new DOMException("The camera stream ended before video started.", "NotReadableError"));
      if (video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) finish();
    };
    const timeout = window.setTimeout(() => finish(Object.assign(new Error("Video preview did not become ready."), { name: "PreviewUnavailable" })), timeoutMs);
    video.addEventListener("loadedmetadata", check);
    video.addEventListener("loadeddata", check);
    video.addEventListener("canplay", check);
    video.addEventListener("playing", check);
    stream.getTracks().forEach(track => track.addEventListener("ended", check));
    check();
  });
}

export default function EmployeeQrScanner() {
  const navigate = useNavigate();
  const { refreshProfile } = useAuth();
  const showCameraDiagnostics = import.meta.env.DEV || (window.location.hostname.endsWith(".vercel.app") && window.location.hostname.includes("-git-"));
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const decoderControls = useRef<IScannerControls | null>(null);
  const generation = useRef(0);
  const checkingRef = useRef(false);
  const [camera, setCamera] = useState(false);
  const [starting, setStarting] = useState(false);
  const [checkingCard, setCheckingCard] = useState(false);
  const [error, setError] = useState("");
  const [manual, setManual] = useState("");
  const [scanMessage, setScanMessage] = useState("Scan the login QR printed on the back of your AiraSpark employee ID.");
  const [diagnostics, setDiagnostics] = useState(emptyDiagnostics);
  const [cameraAttempt, setCameraAttempt] = useState(0);

  const stopCamera = useCallback(() => {
    generation.current += 1;
    decoderControls.current?.stop();
    decoderControls.current = null;
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach(track => track.stop());
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    setCamera(false);
    setStarting(false);
    setDiagnostics(current => ({ ...current, stream: "stopped", trackReadyState: "ended", videoPlayback: "paused", decoder: "stopped" }));
  }, []);

  useEffect(() => () => {
    generation.current += 1;
    decoderControls.current?.stop();
    streamRef.current?.getTracks().forEach(track => track.stop());
    const video = videoRef.current;
    if (video) { video.pause(); video.srcObject = null; }
  }, []);

  useEffect(() => {
    if (!camera || !showCameraDiagnostics) return;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      const stream = streamRef.current;
      const tracks = stream?.getVideoTracks() ?? [];
      setDiagnostics(current => ({
        ...current,
        stream: stream ? (tracks.some(track => track.readyState === "live") ? "live" : "ended") : "not started",
        trackCount: tracks.length,
        trackReadyState: tracks.map(track => `${track.readyState}${track.enabled ? ", enabled" : ", disabled"}`).join("; ") || "none",
        videoPlayback: video ? `${video.paused ? "paused" : "playing"} (readyState ${video.readyState})` : "not mounted",
        videoDimensions: video ? `${video.videoWidth} × ${video.videoHeight}` : "0 × 0",
      }));
    }, 500);
    return () => window.clearInterval(timer);
  }, [camera, showCameraDiagnostics]);

  useEffect(() => {
    if (!camera) return;
    const tracks = streamRef.current?.getVideoTracks() ?? [];
    const handleEnded = () => {
      setError("The camera stream stopped. Start the camera again to continue scanning.");
      stopCamera();
    };
    tracks.forEach(track => track.addEventListener("ended", handleEnded));
    return () => tracks.forEach(track => track.removeEventListener("ended", handleEnded));
  }, [camera, stopCamera]);

  async function validateAndContinue(reference: string) {
    if (checkingRef.current) return;
    checkingRef.current = true;
    stopCamera();
    setCheckingCard(true);
    setError("");
    setScanMessage("Validating employee login QR securely…");
    try {
      await checkPhysicalCardReference(reference);
      navigate(`/employee/scan/${reference}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not verify this employee card.");
    } finally {
      checkingRef.current = false;
      setCheckingCard(false);
    }
  }

  async function authenticateWithCredential(credential: string) {
    if (checkingRef.current) return;
    checkingRef.current = true;
    stopCamera();
    setCheckingCard(true);
    setError("");
    setScanMessage("Validating employee login QR securely…");
    try {
      const result = await loginWithEmployeeQr(credential);
      const user = auth.currentUser;
      if (!user) throw new Error("Firebase did not finish the employee sign-in.");
      const profile = await upsertUserFromAuth(user.uid, { email: user.email, phone: user.phoneNumber, displayName: user.displayName, photoURL: user.photoURL });
      await refreshProfile();
      const role = profile.role || result.role;
      navigate(ROLE_DASHBOARD_PATHS[role as keyof typeof ROLE_DASHBOARD_PATHS] || "/employee", { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to sign in with this employee QR.");
      setScanMessage("Scan a current AiraSpark employee login QR.");
    } finally {
      checkingRef.current = false;
      setCheckingCard(false);
    }
  }

  async function startCamera() {
    if (starting || camera) return;
    setCameraAttempt(count => count + 1);
    setError("");
    setStarting(true);
    setScanMessage("Requesting camera permission…");
    const attempt = ++generation.current;
    if (!window.isSecureContext) {
      setDiagnostics(current => ({ ...current, stream: "blocked: insecure context" }));
      setError("Camera access requires HTTPS. Open this site using its HTTPS address.");
      setStarting(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setDiagnostics(current => ({ ...current, stream: "unsupported" }));
      setError("This browser does not provide camera access. Update iOS and Safari, open this page over HTTPS, or paste the card QR link below.");
      setStarting(false);
      return;
    }

    try {
      setDiagnostics(current => ({ ...current, permission: "requesting", stream: "requesting", decoder: "waiting for live preview" }));

      const constraints: MediaStreamConstraints[] = [
        { audio: false, video: { facingMode: { exact: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } },
        { audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } },
        { audio: false, video: true },
      ];
      let stream: MediaStream | null = null;
      let lastError: unknown;
      for (const [index, constraint] of constraints.entries()) {
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraint);
          break;
        } catch (cause) {
          lastError = cause;
          if (index === constraints.length - 1 || ["NotAllowedError", "PermissionDeniedError", "SecurityError"].includes(errorName(cause))) throw cause;
        }
      }
      if (!stream) throw lastError ?? new Error("The browser did not return a camera stream.");
      if (generation.current !== attempt) { stream.getTracks().forEach(track => track.stop()); return; }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error("Camera preview element was not mounted.");
      video.playsInline = true;
      video.muted = true;
      video.autoplay = true;
      video.setAttribute("playsinline", "true");
      video.setAttribute("webkit-playsinline", "true");
      video.srcObject = stream;
      setDiagnostics(current => ({ ...current, permission: "granted", stream: "received", trackCount: stream!.getVideoTracks().length, trackReadyState: stream!.getVideoTracks().map(track => `${track.readyState}${track.enabled ? ", enabled" : ", disabled"}`).join("; ") || "none" }));

      if (video.readyState < HTMLMediaElement.HAVE_METADATA) {
        await new Promise<void>((resolve, reject) => {
          const timeout = window.setTimeout(() => finish(new Error("Camera metadata did not load.")), 7000);
          const finish = (cause?: Error) => {
            window.clearTimeout(timeout);
            video.removeEventListener("loadedmetadata", loaded);
            video.removeEventListener("error", failed);
            cause ? reject(cause) : resolve();
          };
          const loaded = () => finish();
          const failed = () => finish(new Error("The camera video could not be loaded."));
          video.addEventListener("loadedmetadata", loaded, { once: true });
          video.addEventListener("error", failed, { once: true });
          if (video.readyState >= HTMLMediaElement.HAVE_METADATA) finish();
        });
      }
      try { await video.play(); }
      catch (cause) { throw Object.assign(cause instanceof Error ? cause : new Error("Video playback was blocked."), { name: "PlaybackBlocked" }); }
      await waitForVideo(video, stream);
      if (generation.current !== attempt) return;

      setCamera(true);
      setStarting(false);
      setScanMessage("Live preview ready. Hold your employee login QR inside the frame.");
      setDiagnostics(current => ({ ...current, stream: "live", trackCount: stream!.getVideoTracks().length, trackReadyState: stream!.getVideoTracks().map(track => track.readyState).join(", "), videoPlayback: "playing", videoDimensions: `${video.videoWidth} × ${video.videoHeight}`, decoder: "starting ZXing" }));

      const reader = new BrowserQRCodeReader();
      const controls = await reader.decodeFromVideoElement(video, (result, _decodeError, activeControls) => {
        if (activeControls) decoderControls.current = activeControls;
        if (!result) return;
        const credential = parseEmployeeLoginQr(result.getText());
        if (credential) {
          void authenticateWithCredential(credential);
          return;
        }
        const reference = cardReferenceFrom(result.getText());
        if (!reference) {
          setError("This is not a current AiraSpark employee login QR. Try the QR printed on the back of your ID card.");
          setScanMessage("Keep scanning the employee card QR.");
          return;
        }
        void validateAndContinue(reference);
      });
      if (generation.current !== attempt) controls.stop();
      else {
        decoderControls.current = controls;
        setDiagnostics(current => ({ ...current, decoder: "scanning" }));
      }
    } catch (cause) {
      if (generation.current === attempt) {
        stopCamera();
        setError(cameraError(cause));
        setDiagnostics(current => ({ ...current, permission: ["NotAllowedError", "PermissionDeniedError"].includes(errorName(cause)) ? "denied" : current.permission, stream: "failed", decoder: "not started" }));
      }
    } finally {
      if (generation.current === attempt) setStarting(false);
    }
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const credential = parseEmployeeLoginQr(manual);
    if (credential) { void authenticateWithCredential(credential); return; }
    const reference = cardReferenceFrom(manual) ?? (/^[a-f0-9-]{36}$/i.test(manual.trim()) ? manual.trim() : null);
    if (!reference) { setError("Paste a valid AS-EMP-LOGIN credential or legacy employee card reference."); return; }
    void validateAndContinue(reference);
  }

  return <main className="min-h-screen bg-slate-950 px-4 py-6 text-white sm:grid sm:place-items-center sm:py-8"><section className="mx-auto w-full max-w-lg rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-7"><p className="text-xs font-semibold uppercase tracking-[.22em] text-cyan-300">AiraSpark identity</p><h1 className="mt-3 text-2xl font-bold">Scan Employee Login QR</h1><p className="mt-2 text-sm leading-6 text-slate-300">Use your phone camera to scan the passwordless employee login QR printed on the back of your existing AiraSpark ID card. The server validates the credential, creates a device session, and opens your assigned portal.</p><div className="relative mt-5 aspect-square overflow-hidden rounded-2xl bg-black"><video ref={videoRef} autoPlay muted playsInline className={`h-full w-full object-cover ${camera ? "" : "invisible"}`}/>{!camera && <div className="absolute inset-0 grid place-items-center px-6 text-center text-slate-400">{starting ? "Opening your camera…" : "Live camera preview appears here after you allow access."}</div>}{camera && <><div className="pointer-events-none absolute inset-[12%] rounded-2xl border-2 border-cyan-300/90 shadow-[0_0_0_999px_rgba(0,0,0,0.2)]"/><div className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-3 py-1.5 text-xs font-medium text-white">{scanMessage}</div></>}</div>{!camera && <button type="button" disabled={starting || checkingCard} onClick={() => void startCamera()} className="mt-4 w-full rounded-xl bg-cyan-600 px-5 py-3.5 font-semibold disabled:opacity-60">{starting ? "Opening camera…" : checkingCard ? "Checking employee card…" : cameraAttempt ? "Try camera again" : "Open camera and scan login QR"}</button>}{camera && <button type="button" onClick={stopCamera} className="mt-3 w-full rounded-xl border border-slate-600 px-5 py-3">Stop camera</button>}{checkingCard && <p role="status" className="mt-3 text-center text-sm text-cyan-200">Checking the card reference without revealing employee details…</p>}{error && <p role="alert" className="mt-3 rounded-xl border border-amber-400/20 bg-amber-400/10 p-3 text-sm text-amber-100">{error}</p>}<form onSubmit={submit} className="mt-6 space-y-3 border-t border-slate-700 pt-5"><label className="block text-sm text-slate-300">Manual fallback: paste the employee login QR content<input value={manual} onChange={event => setManual(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-800 p-3 text-white" placeholder="AS-EMP-LOGIN:…" autoCapitalize="off" autoCorrect="off" spellCheck={false}/></label><button disabled={checkingCard} className="w-full rounded-xl border border-slate-600 px-4 py-3 font-medium disabled:opacity-50">{checkingCard ? "Checking card…" : "Continue to verification"}</button></form><Link to="/login" className="mt-5 block text-center text-sm text-cyan-300 underline">Sign in without scanning</Link><p className="mt-4 text-xs text-slate-500">Expired, revoked, and invalid login credentials are rejected by the server. Treat the printed QR like a password and report a lost card immediately.</p>{showCameraDiagnostics&&<details className="mt-5 rounded-xl border border-slate-700 bg-slate-950/70 p-3 text-xs text-slate-300"><summary className="cursor-pointer font-medium text-cyan-200">Camera diagnostics (development/preview only)</summary><dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2"><dt>Secure context</dt><dd>{String(window.isSecureContext)}</dd><dt>Camera permission</dt><dd>{diagnostics.permission}</dd><dt>Camera stream</dt><dd>{diagnostics.stream}</dd><dt>Track count</dt><dd>{diagnostics.trackCount}</dd><dt>Track ready state</dt><dd>{diagnostics.trackReadyState}</dd><dt>Video playback</dt><dd>{diagnostics.videoPlayback}</dd><dt>Video dimensions</dt><dd>{diagnostics.videoDimensions}</dd><dt>QR decoder</dt><dd>{diagnostics.decoder}</dd></dl></details>}</section></main>;
}
