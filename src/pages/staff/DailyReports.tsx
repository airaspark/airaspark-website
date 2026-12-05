import { useEffect, useState } from "react";
import Breadcrumb from "@/components/ui/Breadcrumb";
import { FileText, Clock, Target, AlertTriangle, Calendar } from "lucide-react";
import { useAuthContext } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/useToast";
import { auth } from "@/firebase";

interface StaffReport {
  id: string;
  work: string;
  hoursWorked: number | null;
  workStatus?: "Completed" | "In Progress" | "Pending";
  status: "Completed" | "In Progress" | "Pending";
  achievement: string;
  problems: string;
  tomorrowPlan: string;
  reportDate: string;
  createdAt?: { _seconds?: number; seconds?: number } | string;
}

async function loadStaffReports(): Promise<StaffReport[]> {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in to view your reports.");
  const response = await fetch("/api/employee-modules/dailyReports", { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.message || "Failed to load your reports.");
  return result.records as StaffReport[];
}

async function submitStaffReport(payload: Record<string, unknown>) {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in before submitting a report.");
  const response = await fetch("/api/employee-modules/dailyReports", { method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.message || "Failed to submit report.");
}

export default function DailyReports() {
  const { user } = useAuthContext();
  const toast = useToast();

  const [work, setWork] = useState("");
  const [hoursWorked, setHoursWorked] = useState<number | "">("");
  const [status, setStatus] = useState<"Completed" | "In Progress" | "Pending">("Completed");
  const [achievement, setAchievement] = useState("");
  const [problems, setProblems] = useState("");
  const [tomorrowPlan, setTomorrowPlan] = useState("");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [todayReport, setTodayReport] = useState<StaffReport | null>(null);
  const [reportHistory, setReportHistory] = useState<StaffReport[]>([]);

  useEffect(() => {
    let mounted = true;

    async function load() {
      if (!user) {
        setLoading(false);
        return;
      }

      try {
        const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
        const reports = await loadStaffReports();
        const report = reports.find((item) => item.reportDate === today) || null;
        if (!mounted) return;
        setReportHistory(reports);

        if (report) {
          setTodayReport(report);
          setWork(report.work || "");
          setHoursWorked(report.hoursWorked ?? "");
          setStatus(report.workStatus || "Completed");
          setAchievement(report.achievement || "");
          setProblems(report.problems || "");
          setTomorrowPlan((report as any).tomorrowPlan || "");
        }
      } catch (err) {
        console.error(err);
        toast.error("Failed to load today's report.");
      } finally {
        if (mounted) setLoading(false);
      }
    }

    load();

    return () => {
      mounted = false;
    };
  }, [user]);

  async function handleSubmit() {
    if (!user) return toast.error("User not authenticated.");

    // Prevent duplicate submission by checking again
    setSubmitting(true);
    try {
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
      const existing = (await loadStaffReports()).find((item) => item.reportDate === today) || null;
      if (existing) {
        setTodayReport(existing);
        toast.info("You have already submitted today's report.");
        return;
      }

      await submitStaffReport({ work, hoursWorked: Number(hoursWorked) || 0, status, achievement, problems, tomorrowPlan });

      toast.success("Daily report submitted.");
      const reports = await loadStaffReports();
      setReportHistory(reports);
      const report = reports.find((item) => item.reportDate === today) || null;
      setTodayReport(report);
    } catch (err) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : "Failed to submit report.");
    } finally {
      setSubmitting(false);
    }
  }

  const isSubmitted = Boolean(todayReport);

  return (
    <div className="space-y-8">

      <Breadcrumb
        items={[
          { label: "Dashboard", href: "/staff/dashboard" },
          { label: "Daily Reports" },
        ]}
      />

      <div>
        <h1 className="text-4xl font-bold text-white">Daily Work Report</h1>
        <p className="mt-2 text-gray-400">
          Submit your daily work report before leaving for the day.
        </p>
      </div>

      <div className="rounded-3xl border border-gray-800 bg-gray-900 p-8">

        {loading ? (
          <p className="text-gray-400">Loading...</p>
        ) : (
          <div className="grid gap-6">

            <div>
              <label className="mb-2 flex items-center gap-2 text-sm text-gray-300">
                <FileText size={18} />
                Today's Work
              </label>

              <textarea
                rows={6}
                value={work}
                onChange={(e) => setWork(e.target.value)}
                disabled={isSubmitted}
                className="w-full rounded-xl border border-gray-700 bg-gray-800 p-4 outline-none focus:border-blue-500"
                placeholder="Describe everything you worked on today..."
              />
            </div>

            <div>
              <label className="mb-2 flex items-center gap-2 text-sm text-gray-300">
                <Clock size={18} />
                Hours Worked
              </label>

              <input
                type="number"
                value={hoursWorked}
                onChange={(e) => setHoursWorked(e.target.value === "" ? "" : Number(e.target.value))}
                disabled={isSubmitted}
                className="w-full rounded-xl border border-gray-700 bg-gray-800 p-4 outline-none focus:border-blue-500"
                placeholder="8"
              />
            </div>

            <div>
              <label className="mb-2 flex items-center gap-2 text-sm text-gray-300">
                <Target size={18} />
                Work Status
              </label>

              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as any)}
                disabled={isSubmitted}
                className="w-full rounded-xl border border-gray-700 bg-gray-800 p-4 outline-none focus:border-blue-500"
              >
                <option>Completed</option>
                <option>In Progress</option>
                <option>Pending</option>
              </select>
            </div>

            <div>
              <label className="mb-2 flex items-center gap-2 text-sm text-gray-300">
                <Target size={18} />
                Today's Achievement
              </label>

              <textarea
                rows={3}
                value={achievement}
                onChange={(e) => setAchievement(e.target.value)}
                disabled={isSubmitted}
                className="w-full rounded-xl border border-gray-700 bg-gray-800 p-4 outline-none focus:border-blue-500"
                placeholder="What did you complete today?"
              />
            </div>

            <div>
              <label className="mb-2 flex items-center gap-2 text-sm text-gray-300">
                <AlertTriangle size={18} />
                Problems Faced
              </label>

              <textarea
                rows={3}
                value={problems}
                onChange={(e) => setProblems(e.target.value)}
                disabled={isSubmitted}
                className="w-full rounded-xl border border-gray-700 bg-gray-800 p-4 outline-none focus:border-blue-500"
                placeholder="Any blockers or issues?"
              />
            </div>

            <div>
              <label className="mb-2 flex items-center gap-2 text-sm text-gray-300">
                <Calendar size={18} />
                Plan For Tomorrow
              </label>

              <textarea
                rows={3}
                value={tomorrowPlan}
                onChange={(e) => setTomorrowPlan(e.target.value)}
                disabled={isSubmitted}
                className="w-full rounded-xl border border-gray-700 bg-gray-800 p-4 outline-none focus:border-blue-500"
                placeholder="What will you work on tomorrow?"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm text-gray-300">Upload Screenshot / PDF (Optional)</label>
              <input type="file" className="w-full rounded-xl border border-gray-700 bg-gray-800 p-3" disabled={isSubmitted} />
            </div>

            <div>
              {isSubmitted ? (
                <div className="rounded-xl border border-green-700 bg-green-900/20 p-4 text-green-200">
                  You have already submitted today's report.
                </div>
              ) : (
                <button
                  onClick={handleSubmit}
                  disabled={submitting}
                  className="rounded-xl bg-blue-600 py-4 font-semibold transition hover:bg-blue-700"
                >
                  {submitting ? "Submitting..." : "Submit Daily Report"}
                </button>
              )}
            </div>

          </div>
        )}

      </div>

      <section className="rounded-3xl border border-gray-800 bg-gray-900 p-6 sm:p-8">
        <h2 className="mb-5 text-xl font-semibold text-white">Your submission history</h2>
        {loading ? <p className="text-gray-400">Loading report history…</p> : reportHistory.length === 0 ? <p className="text-gray-400">No reports submitted yet.</p> : <div className="space-y-3">{reportHistory.map((report) => {
          const seconds = typeof report.createdAt === "object" && report.createdAt ? report.createdAt._seconds || report.createdAt.seconds : undefined;
          const createdAt = seconds ? new Date(seconds * 1000).toLocaleString() : report.reportDate || "Date unavailable";
          return <article key={report.id} className="rounded-xl border border-gray-800 bg-gray-950/50 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium text-white">{createdAt}</p><span className="text-sm text-cyan-300">{report.workStatus || report.status}</span></div><p className="mt-2 whitespace-pre-wrap text-sm text-gray-300">{report.work}</p>{Boolean(report.achievement) && <p className="mt-2 text-sm text-gray-400">Achievement: {report.achievement}</p>}{Boolean(report.problems) && <p className="mt-1 text-sm text-gray-400">Challenges: {report.problems}</p>}</article>;
        })}</div>}
      </section>

    </div>
  );
}
