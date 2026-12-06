"use client";

import { useEffect, useState, useRef, type ReactNode } from "react";
import Link from "next/link";
import {
  Phone,
  User,
  Users,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  Plus,
  LoaderCircle,
  X,
  ShieldCheck,
  Building2,
} from "lucide-react";
import styles from "./customers.module.css";

type BookingChild = {
  id: string;
  name: string;
  age_category: string | null;
  position: number;
};

type CheckInInfo = {
  id: string;
  checked_in_at: string;
  walked_out_at: string | null;
  amount_collected: string | number;
  status: string;
};

type CustomerBooking = {
  id: string;
  reference_no: string;
  qr_hash: string;
  booking_type: string;
  booking_date: string;
  start_time: string;
  end_time: string;
  slot_name: string | null;
  service_name: string | null;
  total_price: string | number;
  parent_name: string;
  parent_phone: string | null;
  baby_name: string | null;
  child_count: number;
  branch: {
    id: string;
    name: string;
  };
  checkin: CheckInInfo | null;
  children: BookingChild[];
};

type CustomerRecord = {
  parent_name: string;
  parent_phone: string;
  baby_names: string[];
  children_count: number;
  branch_names: string[];
  total_bookings: number;
  latest_booking_date: string;
  bookings: CustomerBooking[];
};

type ApiResponse = {
  success: boolean;
  count: number;
  total_bookings: number;
  searched_phone: string;
  customers: CustomerRecord[];
  error?: string;
};

export default function CustomerPhoneSearch({ report }: { report: ReactNode }) {
  const [phoneNumber, setPhoneNumber] = useState("");
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [lastSearchedPhone, setLastSearchedPhone] = useState("");
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Auto-search effect as user types (Debounced by 280ms)
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    const digits = phoneNumber.replace(/\D/g, "");

    // If less than 3 digits, reset results
    if (digits.length < 3) {
      setCustomers([]);
      setSearched(false);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);

    debounceTimerRef.current = setTimeout(async () => {
      const cleaned = phoneNumber.trim();
      setSearched(true);
      setLastSearchedPhone(cleaned);
      setError(null);

      try {
        const res = await fetch(`/api/pos/customers/search?phone=${encodeURIComponent(cleaned)}`);
        const data: ApiResponse = await res.json();

        if (!res.ok || !data.success) {
          setError(data.error || "Failed to search customer by mobile number.");
          setCustomers([]);
        } else {
          setCustomers(data.customers || []);
        }
      } catch {
        setError("Network or server connection error. Please try again.");
        setCustomers([]);
      } finally {
        setLoading(false);
      }
    }, 280);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [phoneNumber]);

  function handleClear() {
    setPhoneNumber("");
    setCustomers([]);
    setSearched(false);
    setError(null);
  }

  function formatMoney(amount: string | number) {
    return `LKR ${Number(amount || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
  }

  function formatTimeSlot(start: string, end: string) {
    const s = start.slice(0, 5);
    const e = end.slice(0, 5);
    return `${s} – ${e}`;
  }

  function formatBookingType(type: string) {
    return type.replace(/_/g, " ").replace("ONLINE ", "").replace("WALKIN ", "Walk-in ");
  }

  const digitsTyped = phoneNumber.replace(/\D/g, "");

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.heading}>
          <div>
            <p>CUSTOMER DIRECTORY</p>
            <h1>Customer Phone Search</h1>
            <span>Instant live search by mobile number. Matching records appear automatically as you type.</span>
          </div>
          {report}
        </header>

        {/* Clean, Full-Width Instant Live Search Input (No Search Button) */}
        <section className={styles.searchCard}>
          <div className={styles.searchForm}>
            <div className={styles.inputWrapper}>
              <Phone size={22} className={styles.phoneIcon} aria-hidden="true" />
              <input
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="Type customer mobile number (e.g. 0771234567)..."
                className={styles.phoneInput}
                autoFocus
              />
              {loading && (
                <div className={styles.inputSpinner} title="Searching...">
                  <LoaderCircle size={20} className={styles.loadingSpinner} />
                </div>
              )}
              {phoneNumber && (
                <button
                  type="button"
                  onClick={handleClear}
                  className={styles.inlineClearBtn}
                  title="Clear number"
                  aria-label="Clear number"
                >
                  <X size={18} />
                </button>
              )}
            </div>
          </div>

          <div className={styles.scopeBanner}>
            <ShieldCheck size={16} color="var(--pos-primary)" />
            <span>
              {digitsTyped.length > 0 && digitsTyped.length < 3 ? (
                <strong style={{ color: "#8a4b04" }}>Keep typing... minimum 3 digits required to search</strong>
              ) : (
                "Branch Privacy Protected: Showing results strictly within your authorized branch scope."
              )}
            </span>
          </div>
        </section>

        {/* Error message */}
        {error && (
          <div className={styles.infoState} style={{ borderColor: "#fca5a5", background: "#fff5f5" }}>
            <AlertCircle size={40} color="#dc2626" style={{ marginBottom: 8 }} />
            <h3 style={{ color: "#991b1b" }}>Search Error</h3>
            <p style={{ color: "#b91c1c" }}>{error}</p>
          </div>
        )}

        {/* Initial prompt */}
        {!searched && !loading && !error && (
          <div className={styles.infoState}>
            <div className={styles.infoIcon}>
              <Phone size={48} />
            </div>
            <h3>Instant Customer Lookup as You Type</h3>
            <p>
              Start typing any customer mobile number in the box above. Matching bookings, parent details, and check-in
              records will appear <strong>instantly in real-time</strong> without clicking any button.
            </p>
          </div>
        )}

        {/* Search returned 0 results */}
        {searched && !loading && !error && customers.length === 0 && (
          <div className={styles.infoState}>
            <div className={styles.infoIcon}>
              <AlertCircle size={48} />
            </div>
            <h3>No Customer Records Found</h3>
            <p>
              No bookings matched mobile number <strong>"{lastSearchedPhone}"</strong> within your assigned branch.
            </p>
            <Link href="/pos/bookings/new" className={`${styles.actionBtn} ${styles.primaryBtn}`}>
              <Plus size={18} />
              Create Walk-in Booking for this Number
            </Link>
          </div>
        )}

        {/* Display Matched Customers */}
        {!loading &&
          customers.map((cust, idx) => (
            <article key={idx} className={styles.customerCard}>
              {/* Customer Profile Header */}
              <div className={styles.customerHeader}>
                <div className={styles.customerMeta}>
                  <div className={styles.avatar}>
                    <User size={28} />
                  </div>
                  <div className={styles.customerTitles}>
                    <h2>{cust.parent_name}</h2>
                    <p>
                      <span>
                        <Phone size={15} style={{ verticalAlign: "middle", marginRight: 4 }} />
                        <strong>{cust.parent_phone}</strong>
                      </span>
                      <span>•</span>
                      <span>
                        <Building2 size={15} style={{ verticalAlign: "middle", marginRight: 4 }} />
                        {cust.branch_names.join(", ")}
                      </span>
                      {cust.baby_names.length > 0 && (
                        <>
                          <span>•</span>
                          <span>
                            <Users size={15} style={{ verticalAlign: "middle", marginRight: 4 }} />
                            Children: <strong>{cust.baby_names.join(", ")}</strong>
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className={styles.customerStats}>
                  <div className={styles.statItem}>
                    <small>Total Bookings</small>
                    <strong>{cust.total_bookings}</strong>
                  </div>
                  <div className={styles.statItem}>
                    <small>Last Visit</small>
                    <strong style={{ fontSize: "0.95rem" }}>{cust.latest_booking_date}</strong>
                  </div>
                </div>
              </div>

              {/* Bookings Table for this Customer */}
              <div className={styles.bookingsTableWrapper}>
                <table className={styles.bookingsTable}>
                  <thead>
                    <tr>
                      <th>Booking Ref</th>
                      <th>Date & Slot</th>
                      <th>Service / Type</th>
                      <th>Children</th>
                      <th>Total Amount</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cust.bookings.map((b) => {
                      const isCheckedIn = Boolean(b.checkin && !b.checkin.walked_out_at);
                      const isWalkedOut = Boolean(b.checkin?.walked_out_at);
                      const isAwaiting = !b.checkin;

                      return (
                        <tr key={b.id}>
                          <td>
                            <Link
                              href={`/pos/bookings/${b.id}`}
                              style={{ color: "var(--pos-primary)", fontWeight: 700 }}
                            >
                              {b.reference_no}
                            </Link>
                            <small>{b.branch.name}</small>
                          </td>
                          <td>
                            <strong>
                              <Calendar size={13} style={{ display: "inline", marginRight: 4 }} />
                              {b.booking_date.slice(0, 10)}
                            </strong>
                            <small>
                              <Clock size={13} style={{ display: "inline", marginRight: 4 }} />
                              {formatTimeSlot(b.start_time, b.end_time)}
                              {b.slot_name ? ` · ${b.slot_name}` : ""}
                            </small>
                          </td>
                          <td>
                            <strong>{formatBookingType(b.booking_type)}</strong>
                            <small>{b.service_name || "Playhouse Session"}</small>
                          </td>
                          <td>
                            <strong>{b.baby_name || `${b.child_count} Child`}</strong>
                            {b.children && b.children.length > 0 && (
                              <small>{b.children.map((c) => c.name).join(", ")}</small>
                            )}
                          </td>
                          <td>
                            <strong>{formatMoney(b.total_price)}</strong>
                          </td>
                          <td>
                            {isCheckedIn && (
                              <span className={styles.badgeCheckedIn}>
                                <CheckCircle2 size={13} style={{ marginRight: 4 }} />
                                Checked In
                              </span>
                            )}
                            {isWalkedOut && <span className={styles.badgeCompleted}>Walked Out</span>}
                            {isAwaiting && <span className={styles.badgeWaiting}>Awaiting Check-in</span>}
                          </td>
                          <td>
                            <Link
                              href={`/pos/bookings/${b.id}`}
                              className={styles.actionBtn}
                              style={{
                                minHeight: "36px",
                                padding: "0 12px",
                                fontSize: "0.82rem",
                                color: isAwaiting ? "#fff" : "var(--pos-text)",
                                background: isAwaiting ? "var(--pos-primary)" : "#fff",
                                borderColor: isAwaiting ? "var(--pos-primary)" : "var(--pos-border)",
                              }}
                            >
                              {isAwaiting ? "Check-In →" : "View Details"}
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </article>
          ))}
      </div>
    </main>
  );
}
