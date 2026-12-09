"use client";

import { FileSpreadsheet } from "lucide-react";
import { useState, type FormEvent } from "react";
import styles from "./customers.module.css";

type Branch = { id: string; name: string };
type ReportFormat = "xlsx" | "pdf";

export default function CustomerReport({ branches, canSelectBranch, today }: {
  branches: Branch[];
  canSelectBranch: boolean;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [from, setFrom] = useState(today.slice(0, 7) + "-01");
  const [to, setTo] = useState(today);
  const [downloading, setDownloading] = useState<ReportFormat | null>(null);
  const [error, setError] = useState("");

  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const format: ReportFormat = submitter instanceof HTMLButtonElement && submitter.value === "pdf" ? "pdf" : "xlsx";
    setError("");
    setDownloading(format);
    try {
      const query = new URLSearchParams({ from, to, format });
      if (canSelectBranch && branchId) query.set("branch_id", branchId);
      const response = await fetch("/api/pos/customers/export?" + query, { cache: "no-store" });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error ?? "Customer report could not be downloaded.");
      }

      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "customer-report." + format;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Customer report could not be downloaded.");
    } finally {
      setDownloading(null);
    }
  }

  const buttonStyle = [styles.actionBtn, styles.primaryBtn].join(" ");

  return (
    <div className={styles.customerExport}>
      <button type="button" className={buttonStyle} aria-expanded={open}
        aria-controls={open ? "customer-report-options" : undefined} onClick={() => setOpen(!open)}>
        <FileSpreadsheet size={18} aria-hidden="true" /> Export Customer Report
      </button>
      {open && (
        <form id="customer-report-options" className={styles.customerExportForm} onSubmit={download}
          aria-label="Customer report filters">
          <label>Branch
            {canSelectBranch ? (
              <select value={branchId} onChange={event => setBranchId(event.target.value)}>
                <option value="">All Branches</option>
                {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
              </select>
            ) : <input value={branches[0]?.name ?? ""} readOnly />}
          </label>
          <div className={styles.customerExportDates}>
            <label>From<input type="date" value={from} max={to || undefined} onChange={event => setFrom(event.target.value)} required /></label>
            <label>To<input type="date" value={to} min={from || undefined} onChange={event => setTo(event.target.value)} required /></label>
          </div>
          <small>Includes customers with a phone number who checked in during these dates.</small>
          <div className={styles.customerExportActions}>
            <button type="submit" value="xlsx" className={buttonStyle} disabled={downloading !== null}>
              {downloading === "xlsx" ? "Preparing Excel…" : "Download Excel"}
            </button>
            <button type="submit" value="pdf" className={styles.actionBtn} disabled={downloading !== null}>
              {downloading === "pdf" ? "Preparing PDF…" : "Download PDF"}
            </button>
          </div>
          {error && <div className={styles.customerExportError} role="alert">{error}</div>}
        </form>
      )}
    </div>
  );
}
