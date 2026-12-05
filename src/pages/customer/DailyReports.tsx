import { useCallback, useEffect, useState } from "react";
import { FileText } from "lucide-react";
import { useAuthContext } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/useToast";
import { getProjectsByCustomer } from "@/services/project.service";
import { auth } from "@/firebase";
import type { Project } from "@/types";

interface CustomerReport {
  id: string;
  projectId: string;
  projectTitle: string;
  description: string;
  status: string;
  createdAt?: { _seconds?: number } | string;
}

async function requestReports(method: "GET" | "POST", payload?: Record<string, string>) {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in to continue.");
  const response = await fetch("/api/employee-modules/customerDailyReports", {
    method,
    headers: { Authorization: `Bearer ${await user.getIdToken()}`, ...(payload ? { "Content-Type": "application/json" } : {}) },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.message || "Customer reports could not be loaded.");
  return result as { records: CustomerReport[]; id?: string };
}

function reportDate(value: CustomerReport["createdAt"]) {
  const seconds = typeof value === "object" && value ? value._seconds : undefined;
  const date = seconds ? new Date(seconds * 1000) : new Date(String(value || ""));
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString();
}

export default function CustomerDailyReports() {
  const { user } = useAuthContext();
  const toast = useToast();
  const [projects, setProjects] = useState<Project[]>([]);
  const [reports, setReports] = useState<CustomerReport[]>([]);
  const [projectId, setProjectId] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    if (!user?.entityId) { setProjects([]); setReports([]); setLoading(false); return; }
    setLoading(true);
    try {
      const [projectList, reportList] = await Promise.all([getProjectsByCustomer(user.entityId), requestReports("GET")]);
      setProjects(projectList);
      setReports(reportList.records);
      setProjectId((current) => current || projectList[0]?.id || "");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load your project reports.");
    } finally { setLoading(false); }
  }, [user?.uid, user?.entityId]);

  useEffect(() => { void load(); }, [load]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await requestReports("POST", { projectId, description });
      setDescription("");
      toast.success("Project update submitted.");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not submit your project update.");
    } finally { setSubmitting(false); }
  }

  return <div className="space-y-8">
    <header><h1 className="text-3xl font-bold text-white">Daily Work Reports</h1><p className="mt-2 text-gray-400">Submit project updates and review your report history.</p></header>
    <section className="rounded-3xl border border-gray-800 bg-gray-900 p-6 sm:p-8">
      <h2 className="mb-5 text-xl font-semibold text-white">Submit a project update</h2>
      {projects.length === 0 && !loading ? <p className="text-gray-400">No projects are currently assigned to your account.</p> : <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <label className="block space-y-2 text-sm text-gray-300"><span>Project</span><select required value={projectId} onChange={(event) => setProjectId(event.target.value)} className="portal-input w-full"><option value="">Select a project</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.title || project.projectId}</option>)}</select></label>
        <label className="block space-y-2 text-sm text-gray-300"><span>Work update</span><textarea required minLength={10} maxLength={5000} rows={5} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Describe the work or project progress" className="portal-input w-full resize-y" /></label>
        <button disabled={submitting || loading || !projectId} className="portal-btn-primary disabled:opacity-50">{submitting ? "Submitting…" : "Submit report"}</button>
      </form>}
    </section>
    <section className="rounded-3xl border border-gray-800 bg-gray-900 p-6 sm:p-8"><h2 className="mb-5 text-xl font-semibold text-white">Your submitted reports</h2>
      {loading ? <p className="text-gray-400">Loading reports…</p> : reports.length === 0 ? <p className="text-gray-400">No reports submitted yet.</p> : <div className="space-y-4">{reports.map((report) => <article key={report.id} className="rounded-2xl border border-gray-800 bg-slate-950/50 p-4"><div className="flex items-center gap-2 text-cyan-300"><FileText size={16} /><h3 className="font-semibold">{report.projectTitle}</h3></div><p className="mt-1 text-xs text-gray-500">{reportDate(report.createdAt)} · {report.status}</p><p className="mt-3 whitespace-pre-wrap text-sm text-gray-300">{report.description}</p></article>)}</div>}
    </section>
  </div>;
}
