import { useEffect, useMemo, useState } from "react";
import { collection, getDocs, orderBy, query } from "firebase/firestore";
import { CreditCard } from "lucide-react";
import { db } from "@/firebase";
import { getPaymentHistory } from "@/services/payment-history.service";
import type { Payment } from "@/types";

type InstallmentRow = { id: string; installmentId?: string; amount?: number; status?: string; projectId?: string; customerId?: string; dueDate?: string };
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });

export default function FinancePayments() {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [installments, setInstallments] = useState<InstallmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void Promise.all([
      getPaymentHistory(),
      getDocs(query(collection(db, "installments"), orderBy("dueDate", "asc"))),
    ]).then(([paymentRecords, installmentSnapshot]) => {
      if (!active) return;
      setPayments(paymentRecords);
      setInstallments(installmentSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as InstallmentRow)));
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : "Finance records could not be loaded.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const paid = useMemo(() => payments.reduce((sum, item) => sum + Number(item.amount || 0), 0), [payments]);
  const pending = useMemo(() => installments.filter(item => String(item.status || "").toLowerCase() === "pending").reduce((sum, item) => sum + Number(item.amount || 0), 0), [installments]);
  const total = useMemo(() => installments.reduce((sum, item) => sum + Number(item.amount || 0), 0), [installments]);

  return <section className="space-y-7">
    <header><p className="text-sm font-semibold uppercase tracking-[.2em] text-[var(--portal-accent)]">Finance Portal</p><h1 className="mt-2 text-3xl font-bold text-[var(--portal-text)]">Payments</h1><p className="mt-2 text-[var(--portal-muted)]">Payment records and project installment balances.</p></header>
    {loading ? <div className="portal-card p-10 text-center text-[var(--portal-muted)]">Loading payment records…</div> : error ? <div role="alert" className="portal-card border border-red-500/40 p-5 text-red-300">{error}</div> : <>
      <div className="grid gap-4 sm:grid-cols-3">{[["Collected", currency.format(paid)], ["Pending installments", currency.format(pending)], ["Scheduled installments", currency.format(total)]].map(([label,value]) => <article key={label} className="portal-card p-5"><p className="text-sm text-[var(--portal-muted)]">{label}</p><p className="mt-2 text-2xl font-bold text-[var(--portal-text)]">{value}</p></article>)}</div>
      <div className="portal-card overflow-hidden"><div className="flex items-center gap-3 border-b border-[var(--portal-border)] p-5"><CreditCard className="h-5 w-5 text-[var(--portal-accent)]"/><h2 className="text-lg font-semibold text-[var(--portal-text)]">Recent payments</h2></div><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-[var(--portal-muted)]"><tr><th className="p-4">Payment</th><th className="p-4">Customer</th><th className="p-4">Project</th><th className="p-4">Amount</th><th className="p-4">Status</th></tr></thead><tbody>{payments.length ? payments.map(item => <tr key={item.id} className="border-t border-[var(--portal-border)] text-[var(--portal-text)]"><td className="p-4">{item.paymentId}</td><td className="p-4">{item.customerId}</td><td className="p-4">{item.projectId}</td><td className="p-4">{currency.format(item.amount)}</td><td className="p-4 capitalize">{item.status}</td></tr>) : <tr><td className="p-5 text-[var(--portal-muted)]" colSpan={5}>No payment records found.</td></tr>}</tbody></table></div></div>
      <div className="portal-card overflow-hidden"><div className="border-b border-[var(--portal-border)] p-5"><h2 className="text-lg font-semibold text-[var(--portal-text)]">Installments</h2></div><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-[var(--portal-muted)]"><tr><th className="p-4">Installment</th><th className="p-4">Customer</th><th className="p-4">Project</th><th className="p-4">Due date</th><th className="p-4">Amount</th><th className="p-4">Status</th></tr></thead><tbody>{installments.length ? installments.map(item => <tr key={item.id} className="border-t border-[var(--portal-border)] text-[var(--portal-text)]"><td className="p-4">{item.installmentId || item.id}</td><td className="p-4">{item.customerId || "—"}</td><td className="p-4">{item.projectId || "—"}</td><td className="p-4">{item.dueDate || "—"}</td><td className="p-4">{currency.format(Number(item.amount || 0))}</td><td className="p-4 capitalize">{item.status || "—"}</td></tr>) : <tr><td className="p-5 text-[var(--portal-muted)]" colSpan={6}>No installment records found.</td></tr>}</tbody></table></div></div>
    </>}
  </section>;
}
