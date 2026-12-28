"use client";

import { Banknote, FileSpreadsheet, FileText, Landmark, LoaderCircle, TrendingUp, WalletCards } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import styles from "./Financial.module.css";
import { todaySriLanka } from "@/lib/date";

type Branch = { id: string; name: string };
type MoneyCount = { amount: number; count: number };
type DetailedBooking = {
  reference_no: string;
  category: string;
  parent_name: string;
  parent_phone: string;
  addon_items: string;
  discount: number;
  paid_in_counter: number;
  bank_transfer: number;
  total: number;
};
type DetailedSale = {
  sale_no: string;
  products: string;
  sales_amount: number;
  cost: number;
  profit: number;
  paid_in_counter: number;
  bank_transfer: number;
};
type DetailedExpense = {
  expense_type: string;
  description: string;
  amount: number;
  payment_method: string;
  paid_in_counter: number;
  bank_transfer: number;
};
type ItemSoldSummary = {
  name: string;
  quantity: number;
};

type Data = {
  can_select_branch: boolean;
  branches: Branch[];
  selected_branch_id: string | null;
  summary: {
    gross_amount: number;
    total_discounts: number;
    booking_discounts: number;
    sale_discounts: number;
    overall_income: number;
    overall_expenses: number;
    net_revenue: number;
    operating_profit: number;
    playhouse_revenue: number;
    birthday_revenue: number;
    cafe_revenue: number;
    cafe_cost_of_goods: number;
    cafe_profit: number;
    wastage_loss: number;
    expense_loss: number;
    supplier_purchase_cost: number;
    cash_in: number;
    cash_out: number;
    supplier_cash_paid: number;
    supplier_bank_paid: number;
    expense_cash_paid: number;
    expense_bank_paid: number;
    hand_over_cash: number;
    bank_transfer_total: number;
  };
  booking_breakdown: {
    online_playhouse: MoneyCount;
    walkin_playhouse: MoneyCount;
    online_birthday: MoneyCount;
    walkin_birthday: MoneyCount;
    unknown: MoneyCount;
  };
  detailed_bookings: DetailedBooking[];
  detailed_sales: DetailedSale[];
  detailed_expenses: DetailedExpense[];
  items_sold_summary: ItemSoldSummary[];
  counts: {
    bookings: number;
    sales: number;
    wastage_records: number;
    expenses: number;
    supplier_purchases: number;
  };
};

const money = new Intl.NumberFormat("en-LK", { style: "currency", currency: "LKR" });
const today = () => todaySriLanka();
const currentMonth = () => today().slice(0, 7);

function monthRange(month: string) {
  const [year, monthIndex] = month.split("-").map(Number);
  const from = `${month}-01`;
  const lastDay = new Date(year, monthIndex, 0).getDate();
  return { from, to: `${month}-${String(lastDay).padStart(2, "0")}` };
}

function formatQty(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, "");
}

function SummaryCard({ label, value, sub, tone, icon }: { label: string; value: number; sub?: string; tone?: "income" | "expense" | "net"; icon: React.ReactNode }) {
  return (
    <div className={`${styles.reportMetric} ${tone ? styles[tone] : ""}`}>
      {icon}
      <span>{label}</span>
      <strong>{money.format(value)}</strong>
      {sub && <small className={styles.metricSub}>{sub}</small>}
    </div>
  );
}

function AmountRow({ label, amount, count, emphasize }: { label: string; amount: number; count?: number; emphasize?: boolean }) {
  return (
    <li className={emphasize ? styles.highlightRow : undefined}>
      <span>
        {label}
        {typeof count === "number" && <small>{count} record{count === 1 ? "" : "s"}</small>}
      </span>
      <strong>{money.format(amount)}</strong>
    </li>
  );
}

export function ReportsDashboard() {
  const [data, setData] = useState<Data | null>(null);
  const [branchId, setBranchId] = useState("");
  const [mode, setMode] = useState<"day" | "month">("day");
  const [day, setDay] = useState(today);
  const [month, setMonth] = useState(currentMonth);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState<"xlsx" | "pdf" | null>(null);
  const [exportError, setExportError] = useState("");
  const range = useMemo(() => mode === "day" ? { from: day, to: day } : monthRange(month), [day, mode, month]);
  const query = useMemo(() => {
    const value = new URLSearchParams(range);
    value.set("mode", mode);
    if (branchId) value.set("branch_id", branchId);
    return value.toString();
  }, [branchId, mode, range]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/reports?${query}`, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Report could not be loaded");
      setData(payload);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Report could not be loaded");
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => { void load(); }, [load]);

  const downloadReport = useCallback(async (format: "xlsx" | "pdf") => {
    setExporting(format);
    setExportError("");
    try {
      const parameters = new URLSearchParams(query);
      parameters.set("format", format);
      const response = await fetch(`/api/admin/reports?${parameters.toString()}`, { cache: "no-store" });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error ?? "Export could not be created");
      }
      const disposition = response.headers.get("content-disposition") ?? "";
      const filename = disposition.match(/filename="([^"]+)"/)?.[1] ?? `jaskids-report.${format}`;
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (reason) {
      setExportError(reason instanceof Error ? reason.message : "Export could not be created");
    } finally {
      setExporting(null);
    }
  }, [query]);

  return (
    <div className={styles.layout}>
      <div className={styles.filters}>
        {data?.can_select_branch !== false ? (
          <label>
            Branch
            <select value={branchId} onChange={event => setBranchId(event.target.value)}>
              <option value="">All branches</option>
              {data?.branches.map(branch => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
            </select>
          </label>
        ) : (
          <label>
            Branch
            <input value={data?.branches[0]?.name ?? "Assigned branch"} readOnly />
          </label>
        )}
        <label>
          Report type
          <select value={mode} onChange={event => setMode(event.target.value as "day" | "month")}>
            <option value="day">Day-wise</option>
            <option value="month">Month-wise</option>
          </select>
        </label>
        {mode === "day" ? (
          <label>Date<input type="date" value={day} onChange={event => setDay(event.target.value)} /></label>
        ) : (
          <label>Month<input type="month" value={month} onChange={event => setMonth(event.target.value)} /></label>
        )}
        <div className={styles.exportActions} aria-label="Report downloads">
          <button className={styles.exportPrimary} type="button" onClick={() => void downloadReport("pdf")} disabled={exporting !== null || loading}>
            {exporting === "pdf" ? <LoaderCircle className={styles.spin} size={17} aria-hidden="true" /> : <FileText size={17} aria-hidden="true" />}
            {exporting === "pdf" ? "Preparing PDF…" : "Download PDF"}
          </button>
          <button className={styles.export} type="button" onClick={() => void downloadReport("xlsx")} disabled={exporting !== null || loading}>
            {exporting === "xlsx" ? <LoaderCircle className={styles.spin} size={17} aria-hidden="true" /> : <FileSpreadsheet size={17} aria-hidden="true" />}
            {exporting === "xlsx" ? "Preparing Excel…" : "Export Excel"}
          </button>
        </div>
      </div>

      <p className={styles.exportHelp}>
        <strong>PDF</strong> includes the full management report (Bookings, Cafe Sales &amp; Profit, Expenses, Cash Hand-Over, and Items Sold Summary). <strong>Excel</strong> includes filterable sheets.
      </p>

      {error && <p className={styles.error}>{error}</p>}
      {exportError && <p className={styles.error} role="alert">{exportError}. Check the filters and try the export again.</p>}
      <span className={styles.srOnly} aria-live="polite">{exporting ? `Preparing ${exporting.toUpperCase()} report` : ""}</span>

      {loading || !data ? (
        <p className={styles.state}>{error ? "Report unavailable. Adjust the filters or refresh to retry." : "Building report…"}</p>
      ) : (
        <>
          <section className={styles.reportHeroFour} aria-label="Overall financial summary">
            <SummaryCard
              label="Overall Income"
              value={data.summary.overall_income}
              sub="Playhouse + Birthday + Cafe Profit"
              tone="income"
              icon={<TrendingUp size={20} aria-hidden="true" />}
            />
            <SummaryCard
              label="Operating Profit"
              value={data.summary.operating_profit}
              sub="After Expenses & Wastage"
              tone="net"
              icon={<WalletCards size={20} aria-hidden="true" />}
            />
            <SummaryCard
              label="Hand-Over Cash"
              value={data.summary.hand_over_cash}
              sub="Counter Cash In − Cash Out"
              tone="income"
              icon={<Banknote size={20} aria-hidden="true" />}
            />
            <SummaryCard
              label="Bank Transfer"
              value={data.summary.bank_transfer_total}
              sub="Online + Card (3% net)"
              icon={<Landmark size={20} aria-hidden="true" />}
            />
          </section>

          <div className={styles.reportGrid}>
            <section className={styles.card}>
              <div className={styles.cardHeader}><div><p>INCOME &amp; PROFIT</p><h2>Revenue &amp; Cafe profit</h2></div></div>
              <ul className={styles.list}>
                <AmountRow label="Playhouse Revenue" amount={data.summary.playhouse_revenue} count={data.booking_breakdown.online_playhouse.count + data.booking_breakdown.walkin_playhouse.count} />
                <AmountRow label="Birthday Revenue" amount={data.summary.birthday_revenue} count={data.booking_breakdown.online_birthday.count + data.booking_breakdown.walkin_birthday.count} />
                <AmountRow label="Cafe Sales Revenue" amount={data.summary.cafe_revenue} count={data.counts.sales} />
                <AmountRow label="Cafe Item Cost (COGS)" amount={data.summary.cafe_cost_of_goods} />
                <AmountRow label="Cafe Profit (in Income)" amount={data.summary.cafe_profit} emphasize />
              </ul>
            </section>

            <section className={styles.card}>
              <div className={styles.cardHeader}><div><p>CASH DRAWER</p><h2>Hand-over calculation</h2></div></div>
              <ul className={styles.list}>
                <AmountRow label="Counter Cash Received" amount={data.summary.cash_in} />
                <AmountRow label="Cash Expenses Paid" amount={data.summary.expense_cash_paid} />
                <AmountRow label="Supplier Cash Paid" amount={data.summary.supplier_cash_paid} />
                <AmountRow label="Hand-Over Cash" amount={data.summary.hand_over_cash} emphasize />
              </ul>
            </section>

            <section className={styles.card}>
              <div className={styles.cardHeader}><div><p>OUTGOING &amp; DISCOUNTS</p><h2>Expenses, wastage &amp; discounts</h2></div></div>
              <ul className={styles.list}>
                <AmountRow label="Branch Expenses" amount={data.summary.expense_loss} count={data.counts.expenses} />
                <AmountRow label="Wastage Loss" amount={data.summary.wastage_loss} count={data.counts.wastage_records} />
                <AmountRow label="Total Discounts Given" amount={data.summary.total_discounts} />
                <AmountRow label="Supplier Purchases (Total)" amount={data.summary.supplier_purchase_cost} count={data.counts.supplier_purchases} />
              </ul>
            </section>
          </div>

          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <div><p>BOOKINGS</p><h2>Bookings summary ({data.detailed_bookings.length})</h2></div>
            </div>
            <div className={styles.tableWrap}>
              <table>
                <thead>
                  <tr>
                    <th>Ref No</th>
                    <th>Type</th>
                    <th>Name</th>
                    <th>Phone</th>
                    <th>Add-on Items</th>
                    <th data-numeric>Discount</th>
                    <th data-numeric>Paid in Counter</th>
                    <th data-numeric>Bank Transfer</th>
                  </tr>
                </thead>
                <tbody>
                  {data.detailed_bookings.length === 0 ? (
                    <tr><td colSpan={8}>No checked-in bookings for this period.</td></tr>
                  ) : (
                    data.detailed_bookings.map((booking) => (
                      <tr key={booking.reference_no}>
                        <td><strong>{booking.reference_no}</strong></td>
                        <td>{booking.category}</td>
                        <td>{booking.parent_name}</td>
                        <td>{booking.parent_phone}</td>
                        <td>{booking.addon_items}</td>
                        <td data-numeric>{money.format(booking.discount)}</td>
                        <td data-numeric>{money.format(booking.paid_in_counter)}</td>
                        <td data-numeric>{money.format(booking.bank_transfer)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <div><p>SALES &amp; PROFIT</p><h2>Cafe &amp; item sales ({data.detailed_sales.length})</h2></div>
            </div>
            <div className={styles.tableWrap}>
              <table>
                <thead>
                  <tr>
                    <th>Ref No</th>
                    <th>Products &amp; Qty</th>
                    <th data-numeric>Sales</th>
                    <th data-numeric>Cost (COGS)</th>
                    <th data-numeric>Profit</th>
                    <th data-numeric>Paid in Counter</th>
                    <th data-numeric>Bank Transfer</th>
                  </tr>
                </thead>
                <tbody>
                  {data.detailed_sales.length === 0 ? (
                    <tr><td colSpan={7}>No completed sales for this period.</td></tr>
                  ) : (
                    data.detailed_sales.map((sale) => (
                      <tr key={sale.sale_no}>
                        <td><strong>{sale.sale_no}</strong></td>
                        <td>{sale.products}</td>
                        <td data-numeric>{money.format(sale.sales_amount)}</td>
                        <td data-numeric>{money.format(sale.cost)}</td>
                        <td data-numeric><strong>{money.format(sale.profit)}</strong></td>
                        <td data-numeric>{money.format(sale.paid_in_counter)}</td>
                        <td data-numeric>{money.format(sale.bank_transfer)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {data.detailed_expenses.length > 0 && (
            <section className={styles.card}>
              <div className={styles.cardHeader}>
                <div><p>EXPENSES</p><h2>Branch expenses ({data.detailed_expenses.length})</h2></div>
              </div>
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Description</th>
                      <th data-numeric>Paid in Counter</th>
                      <th data-numeric>Bank Transfer</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.detailed_expenses.map((expense, index) => (
                      <tr key={`${expense.expense_type}-${index}`}>
                        <td><strong>{expense.expense_type}</strong></td>
                        <td>{expense.description}</td>
                        <td data-numeric>{money.format(expense.paid_in_counter)}</td>
                        <td data-numeric>{money.format(expense.bank_transfer)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <div><p>STOCK CHECK SUMMARY</p><h2>Items sold summary (Bookings + Sales)</h2></div>
            </div>
            {data.items_sold_summary.length === 0 ? (
              <p className={styles.cardNote}>No add-on or cafe items sold in this period.</p>
            ) : (
              <ul className={styles.list}>
                {data.items_sold_summary.map((item) => (
                  <li key={item.name}>
                    <span>{item.name}</span>
                    <strong>{formatQty(item.quantity)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
