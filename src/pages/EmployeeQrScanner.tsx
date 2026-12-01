import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BrowserQRCodeReader, type IScannerControls } from "@zxing/browser";

function cardReferenceFrom(raw: string): string | null {
  try {
    const url = new URL(raw, window.location.origin);
    if (url.protocol !== "https:" && url.origin !== window.location.origin) return null;
    return url.pathname.match(/^\/employee\/scan\/([a-f0-9-]{36})\/?$/i)?.[1] ?? null;
  } catch { return null; }
}

function cameraError(cause: unknown): string {
  const name = cause instanceof DOMException ? cause.name : cause && typeof cause === "object" && "name" in cause ? String(cause.name) : "";
  if (!window.isSecureContext) return "Camera access requires HTTPS. Open this site using its HTTPS development or Vercel preview URL.";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") return "Camera permission was denied. Allow camera access for this site in Safari or Chrome settings, then try again.";
  if (name === "NotFoundError" || name === "DevicesNotFoundError") return "No camera is available on this device. Connect or enable a camera, or use the manual fallback.";
  if (name === "NotReadableError" || name === "TrackStartError") return "The camera is unavailable or already in use by another app. Close other camera apps and try again.";
  if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") return "The rear camera could not be selected. Check your camera and browser permissions, or use the manual fallback.";
  if (name === "SecurityError") return "The browser blocked camera access. Open this page over HTTPS and allow camera permission.";
  return cause instanceof Error ? `Could not start QR scanning: ${cause.message}` : "Could not start the camera. Check browser support and site permissions, or use the manual fallback.";
}

export default function EmployeeQrScanner() {
  const navigate = useNavigate();
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<IScannerControls | null>(null);
  const previewCheck = useRef<number | null>(null);
  const [camera, setCamera] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [manual, setManual] = useState("");
  const [scanMessage, setScanMessage] = useState("Point the camera at the QR code on the back of your ID card.");

  function stopCamera() {
    if (previewCheck.current !== null) window.clearTimeout(previewCheck.current);
    previewCheck.current = null;
    controls.current?.stop();
    controls.current = null;
    setCamera(false);
    setStarting(false);
  }

  useEffect(() => () => { if (previewCheck.current !== null) window.clearTimeout(previewCheck.current); controls.current?.stop(); }, []);

  async function startCamera() {
    setError("");
    setScanMessage("Requesting camera permission…");
    if (!window.isSecureContext) {
      setError("Camera access requires HTTPS. Open this site using its HTTPS development or Vercel preview URL.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser does not provide camera access. Update Safari or Chrome and make sure this page is open over HTTPS, or use the manual fallback.");
      return;
    }

    setStarting(true);
    try {
      const reader = new BrowserQRCodeReader();
      const runningControls = await reader.decodeFromConstraints(
        { audio: false, video: { facingMode: { ideal: "environment" } } },
        video.current ?? undefined,
        (result, _decodeError, activeControls) => {
          controls.current = activeControls;
          if (!camera) setCamera(true);
          if (!result) return;
          const reference = cardReferenceFrom(result.getText());
          if (!reference) {
            setError("That QR does not contain a valid AiraSpark employee card reference. Scan the QR on the back of your employee ID.");
            setScanMessage("Still scanning for an AiraSpark employee ID QR…");
            return;
          }
          activeControls.stop();
          controls.current = null;
          setCamera(false);
          navigate(`/employee/scan/${reference}`);
        },
      );
      controls.current = runningControls;
      setStarting(false);
      setCamera(true);
      setScanMessage("Scanning… keep the employee ID QR inside the frame.");
      previewCheck.current = window.setTimeout(() => {
        if (video.current && (video.current.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.current.videoWidth === 0)) {
          stopCamera();
          setError("The camera opened but did not provide a live preview. Check camera permission, close other camera apps, and try again.");
        }
        previewCheck.current = null;
      }, 5000);
    } catch (cause) {
      stopCamera();
      setError(cameraError(cause));
    }
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const reference = cardReferenceFrom(manual) ?? (/^[a-f0-9-]{36}$/i.test(manual.trim()) ? manual.trim() : null);
    if (!reference) { setError("Paste the physical employee card QR link or its 36-character reference."); return; }
    stopCamera();
    navigate(`/employee/scan/${reference}`);
  }

  return <main className="min-h-screen bg-slate-950 px-4 py-6 text-white sm:grid sm:place-items-center sm:py-8"><section className="mx-auto w-full max-w-lg rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-7"><p className="text-xs font-semibold uppercase tracking-[.22em] text-cyan-300">AiraSpark identity</p><h1 className="mt-3 text-2xl font-bold">Scan Employee ID</h1><p className="mt-2 text-sm leading-6 text-slate-300">Use this phone’s camera to scan the QR printed on the back of your physical AiraSpark employee ID card. Scanning identifies the card only; sign-in and official account verification are still required.</p><div className="relative mt-5 aspect-square overflow-hidden rounded-2xl bg-black">{(camera || starting) && <video ref={video} autoPlay muted playsInline className="h-full w-full object-cover"/>}{!camera && <div className="absolute inset-0 grid place-items-center px-6 text-center text-slate-400">{starting ? "Opening your camera…" : "Live camera preview appears here after you allow access."}</div>}{camera && <><div className="pointer-events-none absolute inset-[12%] rounded-2xl border-2 border-cyan-300/90 shadow-[0_0_0_999px_rgba(0,0,0,0.2)]"/><div className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-3 py-1.5 text-xs font-medium text-white">{scanMessage}</div></>}</div>{!camera && <button type="button" disabled={starting} onClick={() => void startCamera()} className="mt-4 w-full rounded-xl bg-cyan-600 px-5 py-3.5 font-semibold disabled:opacity-60">{starting ? "Opening camera…" : "Open camera and scan ID"}</button>}{camera && <button type="button" onClick={stopCamera} className="mt-3 w-full rounded-xl border border-slate-600 px-5 py-3">Stop camera</button>}{error && <p role="alert" className="mt-3 rounded-xl border border-amber-400/20 bg-amber-400/10 p-3 text-sm text-amber-100">{error}</p>}<form onSubmit={submit} className="mt-6 space-y-3 border-t border-slate-700 pt-5"><label className="block text-sm text-slate-300">Manual fallback: paste card QR link or reference<input value={manual} onChange={event => setManual(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-800 p-3 text-white" placeholder="https://…/employee/scan/…" autoCapitalize="off"/></label><button className="w-full rounded-xl border border-slate-600 px-4 py-3 font-medium">Continue to verification</button></form><Link to="/login" className="mt-5 block text-center text-sm text-cyan-300 underline">Sign in without scanning</Link><p className="mt-4 text-xs text-slate-500">Invalid, inactive, expired, or reissued card references are rejected. This QR is never a password.</p></section></main>;
}
