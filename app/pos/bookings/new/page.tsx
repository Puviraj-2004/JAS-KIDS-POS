"use client";
import { DiscountFields } from "@/components/pos/DiscountFields";
import { previewPricing, discountLabel, lineAmount, sumAmounts, type DiscountType } from "@/lib/pricing";

import { ArrowLeft, CalendarDays, Check, CheckCircle2, LoaderCircle, MinusCircle, PackageCheck, Phone, Plus, Printer, UserCheck } from "lucide-react";
import Link from "next/link";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { BookingReceipt } from "@/components/pos/Receipt";
import { dateInputFromTimestamp, todaySriLanka } from "@/lib/date";
import styles from "../bookings.module.css";

type BookingType = "WALKIN_PLAYHOUSE" | "WALKIN_BIRTHDAY";
type PaymentMethod = "CASH" | "CARD" | "ONLINE";
type ProductOption = { id: string; name: string; item_category: string; selling_price: number };
type BookingLine = { rowId: string; productId: string };
type ReceiptItem = { id: string; product_name: string; quantity: number; unit_price: number; line_total: number };
type CustomerMatch = {
  parent_name: string;
  parent_phone: string;
  child_names: string[];
  last_child_count: number;
  total_visits: number;
  last_visit_date: string;
};
type CompletedBooking = {
  reference_no: string;
  receipt_no: string;
  booking_type: BookingType;
  child_count: number;
  booking_date: string;
  start_time: string;
  end_time: string;
  slot_name: string | null;
  service_name: string | null;
  subtotal: number;
  discount: number;
  discount_type: DiscountType;
  discount_value: number;
  total_price: number;
  amount_collected: number;
  amount_received: number;
  change_given: number;
  payment_method: PaymentMethod;
  payment_status: string;
  items: ReceiptItem[];
  receipt: {
    branch_name: string;
    branch_address?: string | null;
    branch_phone?: string | null;
    served_by: string;
    issued_at: string;
    payment_method: PaymentMethod;
  };
};

const MIN_DURATION_MINUTES = 60;
const PAYMENT_METHODS: Array<{ value: PaymentMethod; label: string }> = [
  { value: "CASH", label: "Cash" },
  { value: "CARD", label: "Card" },
  { value: "ONLINE", label: "Online" },
];

const money = new Intl.NumberFormat("en-LK", { style: "currency", currency: "LKR" });

function rowId() {
  return Math.random().toString(36).slice(2);
}

function categoryLabel(value: string) {
  return value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function durationMinutes(start: string, end: string) {
  const [startHour, startMinute] = start.split(":").map(Number);
  const [endHour, endMinute] = end.split(":").map(Number);
  if (Number.isNaN(startHour) || Number.isNaN(startMinute) || Number.isNaN(endHour) || Number.isNaN(endMinute)) {
    return 0;
  }
  return endHour * 60 + endMinute - (startHour * 60 + startMinute);
}

function addMinutesToTime(time: string, minutesToAdd: number) {
  const [hour, minute] = time.split(":").map(Number);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return time;
  const totalMinutes = Math.min(23 * 60 + 59, hour * 60 + minute + minutesToAdd);
  const nextHour = Math.floor(totalMinutes / 60);
  const nextMinute = totalMinutes % 60;
  return `${String(nextHour).padStart(2, "0")}:${String(nextMinute).padStart(2, "0")}`;
}

function today() {
  return todaySriLanka();
}

function timeInputValue(value: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Colombo",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.hour}:${values.minute}`;
}

function nextWalkInSchedule() {
  const interval = 5 * 60_000;
  const start = new Date(Math.ceil(Date.now() / interval) * interval);
  const end = new Date(start.getTime() + MIN_DURATION_MINUTES * 60_000);
  return { bookingDate: dateInputFromTimestamp(start), startTime: timeInputValue(start), endTime: timeInputValue(end) };
}

export default function NewBookingPage() {
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [bookingType, setBookingType] = useState<BookingType>("WALKIN_PLAYHOUSE");
  const [lines, setLines] = useState<BookingLine[]>([{ rowId: rowId(), productId: "" }]);
  const [childCount, setChildCount] = useState("1");
  const [bookingDate, setBookingDate] = useState(today());
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CASH");
  const [discountType, setDiscountType] = useState<DiscountType>("NONE");
  const [discount, setDiscount] = useState("0");
  const [checkoutKey, setCheckoutKey] = useState("");
  const [amountReceived, setAmountReceived] = useState("");
  const [note, setNote] = useState("");
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState<CompletedBooking | null>(null);
  const [childNames, setChildNames] = useState<string[]>([""]);

  // Mobile lookup state
  const [lookupStatus, setLookupStatus] = useState<"idle" | "loading" | "found" | "not_found">("idle");
  const [matchedCustomer, setMatchedCustomer] = useState<CustomerMatch | null>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);

  const activeChildCount = bookingType === "WALKIN_BIRTHDAY" ? 1 : Math.max(1, Math.floor(Number(childCount) || 1));

  // Keep inline child name inputs synced with childCount
  useEffect(() => {
    setChildNames((current) => {
      if (current.length === activeChildCount) return current;
      return Array.from({ length: activeChildCount }, (_, index) => current[index] ?? "");
    });
  }, [activeChildCount]);

  function applyDefaultSchedule() {
    const schedule = nextWalkInSchedule();
    setBookingDate(schedule.bookingDate);
    setStartTime(schedule.startTime);
    setEndTime(schedule.endTime);
  }

  useEffect(() => { applyDefaultSchedule(); }, []);

  useEffect(() => {
    let mounted = true;
    async function loadOptions() {
      setLoadingOptions(true);
      setError("");
      try {
        const response = await fetch(`/api/pos/walkin?booking_type=${bookingType}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Booking options could not be loaded");
        if (mounted) setProducts(data.products ?? []);
      } catch (caught) {
        if (mounted) setError(caught instanceof Error ? caught.message : "Booking options could not be loaded");
      } finally {
        if (mounted) setLoadingOptions(false);
      }
    }
    void loadOptions();
    return () => { mounted = false; };
  }, [bookingType]);

  // Debounced mobile number lookup (zero lag, AbortController cancels stale requests)
  useEffect(() => {
    const digits = contactPhone.replace(/\D/g, "");
    if (digits.length < 7) {
      setLookupStatus("idle");
      setMatchedCustomer(null);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLookupStatus("loading");
      try {
        const response = await fetch(`/api/pos/customers/lookup?phone=${encodeURIComponent(contactPhone.trim())}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) {
          setLookupStatus("idle");
          return;
        }
        const data = await response.json();
        if (data.found && data.customer) {
          const customer: CustomerMatch = data.customer;
          setMatchedCustomer(customer);
          setLookupStatus("found");
          if (customer.parent_name) {
            setContactName(customer.parent_name);
          }
          if (customer.child_names.length > 0) {
            const targetCount = bookingType === "WALKIN_BIRTHDAY" ? 1 : Math.max(1, customer.last_child_count || customer.child_names.length);
            if (bookingType !== "WALKIN_BIRTHDAY") {
              setChildCount(String(targetCount));
            }
            setChildNames(Array.from({ length: targetCount }, (_, index) => customer.child_names[index] ?? ""));
          }
        } else {
          setMatchedCustomer(null);
          setLookupStatus("not_found");
        }
      } catch (caught) {
        if ((caught as Error)?.name !== "AbortError") {
          setLookupStatus("idle");
        }
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [contactPhone, bookingType]);

  const filteredProducts = useMemo(() => {
    if (bookingType === "WALKIN_BIRTHDAY") {
      return products.filter((product) => ["BIRTHDAY_PACKAGE", "SERVICE_ITEM", "OTHER_PACKAGE"].includes(product.item_category));
    }
    return products.filter((product) => product.item_category === "PLAYHOUSE_PACKAGE");
  }, [bookingType, products]);
  const productMap = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);
  const pricedLines = lines.map((line) => {
    const product = productMap.get(line.productId);
    const quantity = product ? 1 : 0;
    const lineTotal = product ? lineAmount(product.selling_price, quantity.toFixed(3)) : 0;
    return { ...line, product, quantity, lineTotal };
  });
  const subtotal = sumAmounts(pricedLines.map(line => line.lineTotal));
  const pricing = previewPricing(subtotal, discountType, discount);
  const total = pricing.total;
  useEffect(() => { setCheckoutKey(crypto.randomUUID()); }, [lines, discountType, discount, amountReceived, paymentMethod, bookingType, childCount, bookingDate, startTime, endTime, contactName, contactPhone, note, childNames]);
  const received = Number(amountReceived || 0);
  const change = Math.max(0, Math.round((received - total) * 100) / 100);
  const currentDuration = durationMinutes(startTime, endTime);
  const durationInvalid = Boolean(startTime && endTime && currentDuration < MIN_DURATION_MINUTES);

  useEffect(() => {
    setLines([{ rowId: rowId(), productId: "" }]);
    setAmountReceived(""); setDiscount("0"); setDiscountType("NONE");
  }, [bookingType]);

  useEffect(() => {
    setAmountReceived(String(total));
  }, [total]);

  function handleStartTimeChange(nextStart: string) {
    setStartTime(nextStart);
    if (nextStart) {
      const nextDuration = durationMinutes(nextStart, endTime);
      if (!endTime || nextDuration < MIN_DURATION_MINUTES) {
        setEndTime(addMinutesToTime(nextStart, MIN_DURATION_MINUTES));
      }
    }
  }

  function updateLine(index: number, nextLine: Partial<BookingLine>) {
    setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, ...nextLine } : line));
  }

  function addLine() {
    setLines((current) => [...current, { rowId: rowId(), productId: "" }]);
  }

  function removeLine(index: number) {
    setLines((current) => current.length === 1 ? current : current.filter((_, lineIndex) => lineIndex !== index));
  }

  function updateChildName(index: number, value: string) {
    setChildNames((current) => current.map((item, itemIndex) => (itemIndex === index ? value : item)));
  }

  function addChildSlot() {
    if (bookingType === "WALKIN_BIRTHDAY") return;
    const nextCount = activeChildCount + 1;
    setChildCount(String(nextCount));
  }

  function removeChildSlot(index: number) {
    if (activeChildCount <= 1 || bookingType === "WALKIN_BIRTHDAY") return;
    const nextNames = childNames.filter((_, itemIndex) => itemIndex !== index);
    setChildNames(nextNames);
    setChildCount(String(nextNames.length));
  }

  function applySavedChildChip(name: string) {
    const existsIndex = childNames.findIndex((item) => item.trim().toLowerCase() === name.trim().toLowerCase());
    if (existsIndex >= 0) return;
    const emptyIndex = childNames.findIndex((item) => !item.trim());
    if (emptyIndex >= 0) {
      updateChildName(emptyIndex, name);
    } else if (bookingType !== "WALKIN_BIRTHDAY") {
      const nextNames = [...childNames, name];
      setChildNames(nextNames);
      setChildCount(String(nextNames.length));
    } else {
      updateChildName(0, name);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (pricing.error) { setError(pricing.error); return; }
    if (durationMinutes(startTime, endTime) < MIN_DURATION_MINUTES) {
      setError("Minimum booking duration is 1 hour (60 minutes).");
      return;
    }
    const selectedItems = pricedLines.filter((line) => line.product && line.quantity > 0).map((line) => ({ product_id: line.product!.id, quantity: line.quantity }));
    if (selectedItems.length === 0) {
      setError("Add at least one package, service, or item.");
      return;
    }
    setSaving(true);
    setError("");
    setCompleted(null);
    try {
      const response = await fetch("/api/pos/walkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          discount_type: discountType, discount_value: discount, idempotency_key: checkoutKey,
          booking_type: bookingType,
          items: selectedItems,
          child_count: activeChildCount,
          booking_date: bookingDate,
          start_time: startTime,
          end_time: endTime,
          contact_name: contactName,
          contact_phone: contactPhone,
          payment_method: paymentMethod,
          amount_received: Number(amountReceived),
          note,
          child_names: childNames.map((name) => name.trim()).filter(Boolean),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "Booking could not be completed");
        return;
      }
      if (data.duplicate) { window.location.assign(`/pos/bookings/${data.booking_id}`); return; }
      setCompleted(data);
    } catch {
      setError("Booking could not be completed. Check the connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  function resetForm() {
    setCompleted(null);
    setLines([{ rowId: rowId(), productId: "" }]);
    setChildCount("1");
    applyDefaultSchedule();
    setContactName("");
    setContactPhone("");
    setMatchedCustomer(null);
    setLookupStatus("idle");
    setAmountReceived(""); setDiscount("0"); setDiscountType("NONE");
    setNote("");
    setPaymentMethod("CASH");
    setChildNames([""]);
    setError("");
    setTimeout(() => phoneInputRef.current?.focus(), 0);
  }

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <nav className={styles.top}>
          <Link href="/pos/bookings"><ArrowLeft size={18} aria-hidden="true" />Bookings</Link>
          <Link className={styles.primary} href="/pos/scan">Scan QR</Link>
        </nav>
        <header className={styles.heading}>
          <div>
            <p>COUNTER BOOKING</p>
            <h1>New walk-in booking</h1>
            <span>Select booking type, enter mobile number to auto-fill customer details, choose packages, and collect payment.</span>
          </div>
        </header>

        {error && <div className={styles.errorBanner} role="alert">{error}</div>}

        {completed ? (
          <section className={styles.completeScreen}>
            <div className={styles.successMark}><CheckCircle2 size={36} aria-hidden="true" /></div>
            <p>BOOKING COMPLETE</p>
            <h2>{completed.reference_no}</h2>
            <span>Receipt {completed.receipt_no} · {money.format(completed.amount_collected)} collected</span>
            <div className={styles.completeItems}>
              {completed.items.map((item) => (
                <div key={item.id}>
                  <span>{item.product_name}</span>
                  <strong>{item.quantity} × {money.format(item.unit_price)} = {money.format(item.line_total)}</strong>
                </div>
              ))}
            </div>
            <div className={styles.completeGrid}>
              <div><small>Booking type</small><strong>{completed.booking_type === "WALKIN_BIRTHDAY" ? "Walk-in Birthday" : "Walk-in Playhouse"}</strong></div>
              <div><small>Date & time</small><strong>{completed.booking_date} · {completed.start_time}–{completed.end_time}</strong></div>
              <div><small>Subtotal</small><strong>{money.format(completed.subtotal)}</strong></div><div><small>{discountLabel(completed.discount_type, completed.discount_value)}</small><strong>-{money.format(completed.discount)}</strong></div><div><small>Total</small><strong>{money.format(completed.total_price)}</strong></div>
              <div><small>Change</small><strong>{money.format(completed.change_given)}</strong></div>
            </div>
            <div className={styles.completeActions}>
              <button type="button" className={styles.primaryButton} onClick={() => window.print()}><Printer size={18} aria-hidden="true" />Print receipt</button>
              <button type="button" className={styles.secondaryButton} onClick={resetForm}><Plus size={18} aria-hidden="true" />New booking</button>
            </div>
          </section>
        ) : (
          <form className={styles.bookingForm} onSubmit={handleSubmit}>
            <section className={styles.typePicker} aria-label="Booking type">
              <button type="button" aria-pressed={bookingType === "WALKIN_PLAYHOUSE"} onClick={() => setBookingType("WALKIN_PLAYHOUSE")}>
                <div className={styles.typeCardTop}>
                  <span className={styles.typeIcon}><PackageCheck size={20} aria-hidden="true" /></span>
                  {bookingType === "WALKIN_PLAYHOUSE" && (
                    <span className={styles.typeSelectedPill}><Check size={14} aria-hidden="true" />Selected</span>
                  )}
                </div>
                <strong>Walk-in Playhouse</strong>
                <span>Counter playhouse booking</span>
              </button>
              <button type="button" aria-pressed={bookingType === "WALKIN_BIRTHDAY"} onClick={() => setBookingType("WALKIN_BIRTHDAY")}>
                <div className={styles.typeCardTop}>
                  <span className={styles.typeIcon}><CalendarDays size={20} aria-hidden="true" /></span>
                  {bookingType === "WALKIN_BIRTHDAY" && (
                    <span className={styles.typeSelectedPill}><Check size={14} aria-hidden="true" />Selected</span>
                  )}
                </div>
                <strong>Walk-in Birthday</strong>
                <span>Birthday items, hall, services, and packages</span>
              </button>
            </section>

            <div className={styles.formColumn}>
              <section className={styles.formCard}>
                <div className={styles.cardHeader}>
                  <div>
                    <p>CUSTOMER & SCHEDULE</p>
                    <h2>{bookingType === "WALKIN_BIRTHDAY" ? "Birthday booking details" : "Playhouse booking details"}</h2>
                  </div>
                </div>
                <div className={styles.formGrid}>
                  <label>
                    <span>Mobile number</span>
                    <div className={styles.inputWithIcon}>
                      <Phone size={16} aria-hidden="true" />
                      <input
                        ref={phoneInputRef}
                        type="tel"
                        autoFocus
                        value={contactPhone}
                        onChange={(event) => setContactPhone(event.target.value)}
                        placeholder="e.g. 077 123 4567"
                        autoComplete="off"
                      />
                    </div>
                  </label>
                  <label>
                    <span>Customer name</span>
                    <input
                      value={contactName}
                      onChange={(event) => setContactName(event.target.value)}
                      placeholder="Auto-fills or type name"
                    />
                  </label>

                  {lookupStatus !== "idle" && (
                    <div className={`${styles.fullField} ${styles.lookupRow}`} aria-live="polite">
                      {lookupStatus === "loading" && (
                        <span className={`${styles.lookupBadge} ${styles.lookupLoading}`}>
                          <LoaderCircle size={14} className={styles.spinner} aria-hidden="true" />
                          Checking customer...
                        </span>
                      )}
                      {lookupStatus === "found" && matchedCustomer && (
                        <span className={`${styles.lookupBadge} ${styles.lookupFound}`}>
                          <UserCheck size={15} aria-hidden="true" />
                          Returning customer · {matchedCustomer.total_visits} {matchedCustomer.total_visits === 1 ? "visit" : "visits"}
                        </span>
                      )}
                      {lookupStatus === "not_found" && (
                        <span className={`${styles.lookupBadge} ${styles.lookupNew}`}>
                          New customer
                        </span>
                      )}
                    </div>
                  )}

                  <label>
                    <span>Children</span>
                    <input
                      type="number"
                      min="1"
                      value={bookingType === "WALKIN_BIRTHDAY" ? "1" : childCount}
                      onChange={(event) => setChildCount(event.target.value)}
                      disabled={bookingType === "WALKIN_BIRTHDAY"}
                    />
                  </label>
                  <label>
                    <span>Date</span>
                    <input required type="date" value={bookingDate} onChange={(event) => setBookingDate(event.target.value)} />
                  </label>
                  <label>
                    <span>Start time</span>
                    <input
                      required
                      type="time"
                      value={startTime}
                      onChange={(event) => handleStartTimeChange(event.target.value)}
                    />
                  </label>
                  <label>
                    <span>End time <small>(Min 1 hr)</small></span>
                    <input
                      required
                      type="time"
                      value={endTime}
                      onChange={(event) => setEndTime(event.target.value)}
                      aria-invalid={durationInvalid}
                    />
                  </label>
                  {durationInvalid && (
                    <p className={`${styles.fullField} ${styles.fieldWarning}`} role="alert">
                      Minimum booking duration is 1 hour (60 minutes).
                    </p>
                  )}

                  <div className={`${styles.fullField} ${styles.inlineChildrenSection}`}>
                    <div className={styles.inlineChildrenHeader}>
                      <span>Child names <small>(Optional)</small></span>
                      {bookingType !== "WALKIN_BIRTHDAY" && (
                        <button type="button" className={styles.addChildBtn} onClick={addChildSlot}>
                          <Plus size={14} aria-hidden="true" />Add child
                        </button>
                      )}
                    </div>

                    {matchedCustomer && matchedCustomer.child_names.length > 0 && (
                      <div className={styles.savedKidsRow}>
                        <small>Saved kids:</small>
                        {matchedCustomer.child_names.map((savedName) => {
                          const isSelected = childNames.some((item) => item.trim().toLowerCase() === savedName.trim().toLowerCase());
                          return (
                            <button
                              key={savedName}
                              type="button"
                              className={isSelected ? styles.savedKidChipActive : styles.savedKidChip}
                              onClick={() => applySavedChildChip(savedName)}
                            >
                              {isSelected && <Check size={12} aria-hidden="true" />}
                              {savedName}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className={styles.inlineChildGrid}>
                      {childNames.map((name, index) => (
                        <div className={styles.inlineChildRow} key={index}>
                          <input
                            value={name}
                            onChange={(event) => updateChildName(index, event.target.value)}
                            placeholder={`Child ${index + 1} name`}
                            aria-label={`Child ${index + 1} name`}
                          />
                          {bookingType !== "WALKIN_BIRTHDAY" && activeChildCount > 1 && (
                            <button
                              type="button"
                              className={styles.iconAction}
                              onClick={() => removeChildSlot(index)}
                              aria-label={`Remove child ${index + 1}`}
                            >
                              <MinusCircle size={18} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              <section className={styles.formCard}>
                <div className={styles.cardHeader}>
                  <div>
                    <p>BOOKING ITEMS</p>
                    <h2>Add packages, services, or items</h2>
                  </div>
                  <button type="button" className={styles.smallAction} onClick={addLine}><Plus size={16} aria-hidden="true" />Add item</button>
                </div>
                <div className={styles.bookingItems}>
                  {lines.map((line, index) => {
                    const selectedProduct = productMap.get(line.productId);
                    return (
                      <div className={styles.bookingItemRow} key={line.rowId}>
                        <label>
                          <span>Item</span>
                          <select required value={line.productId} onChange={(event) => updateLine(index, { productId: event.target.value })} disabled={loadingOptions}>
                            <option value="">{loadingOptions ? "Loading..." : "Select item"}</option>
                            {filteredProducts.map((product) => <option key={product.id} value={product.id}>{product.name} · {categoryLabel(product.item_category)} · {money.format(product.selling_price)}</option>)}
                          </select>
                        </label>
                        <div className={styles.lineTotal}>
                          <span>Line total</span>
                          <strong>{money.format(selectedProduct ? selectedProduct.selling_price : 0)}</strong>
                        </div>
                        <button type="button" className={styles.iconAction} disabled={lines.length === 1} onClick={() => removeLine(index)} aria-label="Remove item">
                          <MinusCircle size={20} aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className={styles.formCard}>
                <div className={styles.cardHeader}>
                  <div>
                    <p>PAYMENT & NOTES</p>
                    <h2>Discount and payment</h2>
                  </div>
                </div>
                <div className={styles.formGrid}>
                  <DiscountFields type={discountType} value={discount} subtotal={subtotal} error={pricing.error} disabled={saving} onTypeChange={setDiscountType} onValueChange={setDiscount} />
                  <div className={styles.paymentMethodField}>
                    <span>Payment method</span>
                    <div className={styles.paymentPills} role="group" aria-label="Payment method">
                      {PAYMENT_METHODS.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={paymentMethod === option.value}
                          onClick={() => setPaymentMethod(option.value)}
                          disabled={saving}
                        >
                          {paymentMethod === option.value && <Check size={14} aria-hidden="true" />}
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label>
                    <span>Amount received</span>
                    <input required type="number" min={total} step="0.01" value={amountReceived} onChange={(event) => setAmountReceived(event.target.value)} />
                  </label>
                  <label className={styles.fullField}>
                    <span>Note</span>
                    <textarea value={note} onChange={(event) => setNote(event.target.value)} placeholder="Optional note" />
                  </label>
                </div>
              </section>
            </div>

            <aside className={styles.paymentPreview}>
              <div><span>Items</span><strong>{pricedLines.filter((line) => line.product && line.quantity > 0).length}</strong></div>
              <div><span>Duration</span><strong>{currentDuration > 0 ? `${currentDuration} min` : "—"}</strong></div>
              <div><span>Subtotal</span><strong>{money.format(subtotal)}</strong></div>
              <div><span>{discountLabel(discountType, discount)}</span><strong>-{money.format(pricing.discount)}</strong></div>
              <div><span>Total</span><strong>{money.format(total)}</strong></div>
              <div><span>Amount received</span><strong>{money.format(received)}</strong></div>
              <div><span>Change</span><strong>{money.format(change)}</strong></div>
              <button type="submit" disabled={saving || loadingOptions || subtotal <= 0 || Boolean(pricing.error) || durationInvalid}>
                {saving && <LoaderCircle className={styles.spinner} size={18} aria-hidden="true" />}
                {saving ? "Completing booking..." : "Complete booking"}
              </button>
            </aside>
          </form>
        )}
      </div>
      {completed && (
        <BookingReceipt
          receiptNo={completed.receipt_no}
          referenceNo={completed.reference_no}
          bookingType={completed.booking_type}
          serviceName={completed.service_name}
          slotName={completed.slot_name}
          childCount={completed.child_count}
          bookingDate={completed.booking_date}
          startTime={completed.start_time}
          endTime={completed.end_time}
          durationMinutes={durationMinutes(completed.start_time, completed.end_time)}
          subtotal={completed.subtotal} discount={completed.discount} discountType={completed.discount_type} discountValue={completed.discount_value}
          total={completed.total_price}
          paidBefore={0}
          collectedNow={completed.amount_collected}
          paymentMethod={completed.payment_method}
          paymentStatus={completed.payment_status}
          items={completed.items}
          branchName={completed.receipt.branch_name}
          branchAddress={completed.receipt.branch_address}
          branchPhone={completed.receipt.branch_phone}
          servedBy={completed.receipt.served_by}
          issuedAt={completed.receipt.issued_at}
        />
      )}
    </main>
  );
}
