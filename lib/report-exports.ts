import fs from "fs";
import path from "path";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { PaymentDirection, SaleStatus, StockMovementType } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type FinancialReport = Awaited<ReturnType<typeof import("@/lib/accounts").financialData>>;

const BRAND = "087454";
const BRAND_DARK = "163B31";
const GOLD = "D6A33C";
const LIGHT = "EAF4EF";
const BORDER = "CFDED7";
const MONEY_FORMAT = '"Rs." #,##0.00;[Red]-"Rs." #,##0.00';
const DATE_FORMAT = "dd mmm yyyy";
const DATE_TIME_FORMAT = "dd mmm yyyy hh:mm";

const sriLankaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Colombo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const sriLankaDateTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Colombo",
  dateStyle: "medium",
  timeStyle: "short",
});

export async function reportExportData(branchId: string | null, from: Date, to: Date) {
  const branchWhere = branchId ? { branch_id: branchId } : {};
  const [checkins, sales, payments, expenses, purchases, wastage] = await Promise.all([
    prisma.checkIn.findMany({
      where: { ...branchWhere, status: "CHECKED_IN", checked_in_at: { gte: from, lte: to } },
      include: {
        branch: { select: { name: true } },
        staff: { select: { name: true } },
        booking: { include: { items: true } },
      },
      orderBy: { checked_in_at: "asc" },
    }),
    prisma.sale.findMany({
      where: { ...branchWhere, status: SaleStatus.COMPLETED, created_at: { gte: from, lte: to } },
      include: {
        branch: { select: { name: true } },
        cashier: { select: { name: true } },
        items: true,
        transaction: { select: { receipt_no: true } },
      },
      orderBy: { created_at: "asc" },
    }),
    prisma.payment.findMany({
      where: { ...branchWhere, paid_at: { gte: from, lte: to } },
      include: {
        branch: { select: { name: true } },
        staff: { select: { name: true } },
        booking: { select: { reference_no: true } },
        sale: { select: { sale_no: true } },
        expense: { select: { description: true } },
        purchase: { select: { purchase_no: true } },
        wastage: { select: { reference_id: true } },
      },
      orderBy: { paid_at: "asc" },
    }),
    prisma.branchExpense.findMany({
      where: { ...branchWhere, incurred_at: { gte: from, lte: to } },
      include: {
        branch: { select: { name: true } },
        expense_type: { select: { name: true } },
        staff: { select: { name: true } },
      },
      orderBy: { incurred_at: "asc" },
    }),
    prisma.supplierPurchase.findMany({
      where: { ...branchWhere, purchased_at: { gte: from, lte: to } },
      include: {
        branch: { select: { name: true } },
        supplier: { select: { name: true } },
        staff: { select: { name: true } },
        items: { include: { product: { select: { name: true } } } },
      },
      orderBy: { purchased_at: "asc" },
    }),
    prisma.stockMovement.findMany({
      where: { ...branchWhere, type: StockMovementType.WASTAGE, created_at: { gte: from, lte: to } },
      include: {
        branch: { select: { name: true } },
        product: { select: { name: true } },
        staff: { select: { name: true } },
      },
      orderBy: { created_at: "asc" },
    }),
  ]);

  return { checkins, sales, payments, expenses, purchases, wastage };
}

export type ReportExportData = Awaited<ReturnType<typeof reportExportData>>;

function number(value: unknown) {
  return Number(value ?? 0);
}

function sourceReference(payment: ReportExportData["payments"][number]) {
  return payment.booking?.reference_no
    ?? payment.sale?.sale_no
    ?? payment.purchase?.purchase_no
    ?? payment.expense?.description
    ?? payment.wastage?.reference_id
    ?? "";
}

function localExcelDate(value: Date) {
  return new Date(value.getTime() + 5.5 * 60 * 60 * 1000);
}

function formatEnum(value: string) {
  return value.toLowerCase().split("_").map(word => `${word[0]?.toUpperCase() ?? ""}${word.slice(1)}`).join(" ");
}

function safeSheetName(value: string) {
  return value.replace(/[\\/?*\[\]:]/g, " ").slice(0, 31);
}

function addDataSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  columns: Array<{ header: string; key: string; width?: number; style?: "money" | "date" | "datetime" | "number" | "decimal" }>,
  rows: Array<Record<string, unknown>>,
) {
  const sheet = workbook.addWorksheet(safeSheetName(name), { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = columns.map(column => ({ header: column.header, key: column.key, width: column.width ?? 18 }));
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  const header = sheet.getRow(1);
  header.height = 26;
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${BRAND}` } };
  header.alignment = { vertical: "middle" };
  rows.forEach(row => sheet.addRow(row));
  columns.forEach((column, index) => {
    const excelColumn = sheet.getColumn(index + 1);
    if (column.style === "money") excelColumn.numFmt = MONEY_FORMAT;
    if (column.style === "date") excelColumn.numFmt = DATE_FORMAT;
    if (column.style === "datetime") excelColumn.numFmt = DATE_TIME_FORMAT;
    if (column.style === "number") excelColumn.numFmt = "0.000";
    if (column.style === "decimal") excelColumn.numFmt = "0.00";
  });
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber > 1 && rowNumber % 2 === 1) {
      row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF6FAF8" } };
    }
    row.alignment = { vertical: "top", wrapText: true };
  });
  if (!rows.length) sheet.addRow(["No records for this period"]);
  return sheet;
}

function analysis(data: ReportExportData) {
  const days = new Map<string, { bookings: number; sales: number; expenses: number; purchases: number; wastage: number }>();
  const day = (value: Date) => {
    const key = sriLankaDate.format(value);
    const current = days.get(key) ?? { bookings: 0, sales: 0, expenses: 0, purchases: 0, wastage: 0 };
    days.set(key, current);
    return current;
  };
  data.checkins.forEach(item => { day(item.checked_in_at).bookings += number(item.booking.total_price); });
  data.sales.forEach(item => { day(item.created_at).sales += number(item.total); });
  data.expenses.forEach(item => { day(item.incurred_at).expenses += number(item.amount); });
  data.purchases.forEach(item => { day(item.purchased_at).purchases += number(item.total); });
  data.wastage.forEach(item => { day(item.created_at).wastage += number(item.quantity) * number(item.unit_cost); });

  const products = new Map<string, { quantity: number; revenue: number }>();
  data.sales.flatMap(sale => sale.items).forEach(item => {
    const current = products.get(item.product_name) ?? { quantity: 0, revenue: 0 };
    current.quantity += number(item.quantity);
    current.revenue += number(item.line_total);
    products.set(item.product_name, current);
  });

  const paymentMethods = new Map<string, number>();
  data.payments.filter(payment => payment.direction === PaymentDirection.INCOME).forEach(payment => {
    paymentMethods.set(formatEnum(payment.method), (paymentMethods.get(formatEnum(payment.method)) ?? 0) + number(payment.amount));
  });

  return {
    daily: Array.from(days.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([date, values]) => ({
      date,
      ...values,
      income: values.bookings + values.sales,
      outgoing: values.expenses + values.purchases + values.wastage,
      net: values.bookings + values.sales - values.expenses - values.purchases - values.wastage,
    })),
    products: Array.from(products.entries()).map(([product, values]) => ({ product, ...values })).sort((a, b) => b.revenue - a.revenue),
    paymentMethods: Array.from(paymentMethods.entries()).map(([method, amount]) => ({ method, amount })).sort((a, b) => b.amount - a.amount),
  };
}

export async function buildExcelReport(options: {
  data: ReportExportData;
  financial: FinancialReport;
  branchName: string;
  from: Date;
  to: Date;
}) {
  const { data, financial, branchName, from, to } = options;
  const insights = analysis(data);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "JAS KIDS POS";
  workbook.company = "JAS KIDS";
  workbook.subject = "Financial and operations report";
  workbook.created = new Date();
  workbook.modified = new Date();
  workbook.calcProperties.fullCalcOnLoad = true;

  const summary = workbook.addWorksheet("Summary", { properties: { tabColor: { argb: `FF${BRAND}` } } });
  summary.columns = [{ width: 34 }, { width: 22 }, { width: 18 }, { width: 18 }];
  summary.mergeCells("A1:D1");
  summary.getCell("A1").value = "JAS KIDS — FINANCIAL & OPERATIONS REPORT";
  summary.getCell("A1").font = { bold: true, size: 18, color: { argb: "FFFFFFFF" } };
  summary.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${BRAND_DARK}` } };
  summary.getCell("A1").alignment = { vertical: "middle", horizontal: "left" };
  summary.getRow(1).height = 38;
  [["Branch", branchName], ["Period", `${sriLankaDate.format(from)} to ${sriLankaDate.format(to)}`], ["Generated", sriLankaDateTime.format(new Date())]].forEach(row => summary.addRow(row));
  summary.addRow([]);
  const addSection = (title: string, rows: Array<[string, number]>, money = true) => {
    const titleRow = summary.addRow([title]);
    titleRow.font = { bold: true, color: { argb: `FF${BRAND_DARK}` } };
    titleRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${LIGHT}` } };
    rows.forEach(([label, value]) => {
      const row = summary.addRow([label, value]);
      if (money) row.getCell(2).numFmt = MONEY_FORMAT;
    });
    summary.addRow([]);
  };
  addSection("Financial overview", [
    ["Overall income (Playhouse + Birthday + Cafe profit)", financial.summary.overall_income],
    ["Operating profit (after Expenses & Wastage)", financial.summary.operating_profit],
    ["Hand-over cash (Counter drawer)", financial.summary.hand_over_cash],
    ["Bank transfer (Online + Card net)", financial.summary.bank_transfer_total],
    ["Total discounts", financial.summary.total_discounts],
  ]);
  addSection("Revenue & Cafe profit", [
    ["Playhouse revenue", financial.summary.playhouse_revenue],
    ["Birthday revenue", financial.summary.birthday_revenue],
    ["Cafe sales revenue", financial.summary.cafe_revenue],
    ["Cafe item cost (COGS)", financial.summary.cafe_cost_of_goods],
    ["Cafe profit", financial.summary.cafe_profit],
  ]);
  addSection("Cash hand-over breakdown", [
    ["Counter cash received", financial.summary.cash_in],
    ["Cash expenses paid", financial.summary.expense_cash_paid],
    ["Supplier cash paid", financial.summary.supplier_cash_paid],
    ["Hand-over cash", financial.summary.hand_over_cash],
  ]);
  addSection("Discounts", [
    ["Booking discounts", financial.summary.booking_discounts],
    ["Sales discounts", financial.summary.sale_discounts],
  ]);
  addSection("Outgoing", [
    ["Wastage loss", financial.summary.wastage_loss],
    ["Operating expenses", financial.summary.expense_loss],
    ["Supplier purchases", financial.summary.supplier_purchase_cost],
  ]);
  addSection("Activity", [
    ["Checked-in bookings", financial.counts.bookings],
    ["Completed sales", financial.counts.sales],
    ["Expense records", financial.counts.expenses],
    ["Supplier purchases", financial.counts.supplier_purchases],
    ["Wastage records", financial.counts.wastage_records],
  ], false);
  summary.views = [{ state: "frozen", ySplit: 5 }];
  summary.getColumn(2).alignment = { horizontal: "right" };

  addDataSheet(workbook, "Items Sold Summary", [
    { header: "Item Name", key: "name", width: 32 },
    { header: "Total Qty Sold", key: "quantity", width: 18, style: "number" },
  ], financial.items_sold_summary.map(item => ({ name: item.name, quantity: item.quantity })));

  addDataSheet(workbook, "Daily Summary", [
    { header: "Date", key: "date", width: 16 },
    { header: "Booking Revenue", key: "bookings", width: 20, style: "money" },
    { header: "Sales Revenue", key: "sales", width: 18, style: "money" },
    { header: "Income", key: "income", width: 18, style: "money" },
    { header: "Expenses", key: "expenses", width: 18, style: "money" },
    { header: "Purchases", key: "purchases", width: 18, style: "money" },
    { header: "Wastage", key: "wastage", width: 18, style: "money" },
    { header: "Outgoing", key: "outgoing", width: 18, style: "money" },
    { header: "Net", key: "net", width: 18, style: "money" },
  ], insights.daily);

  addDataSheet(workbook, "Bookings", [
    { header: "Check-in Date", key: "checkedInAt", width: 22, style: "datetime" },
    { header: "Reference", key: "reference", width: 18 },
    { header: "Branch", key: "branch", width: 22 },
    { header: "Booking Type", key: "type", width: 22 },
    { header: "Parent / Customer", key: "customer", width: 24 },
    { header: "Phone", key: "phone", width: 18 },
    { header: "Children", key: "children", width: 12 },
    { header: "Booking Date", key: "bookingDate", width: 16, style: "date" },
    { header: "Time", key: "time", width: 18 },
    { header: "Subtotal", key: "subtotal", width: 16, style: "money" },
    { header: "Discount Type", key: "discountType", width: 17 },
    { header: "Discount Value (Rate / Amount)", key: "discountValue", width: 28, style: "decimal" },
    { header: "POS Discount", key: "discount", width: 16, style: "money" },
    { header: "Website Benefit", key: "externalDiscount", width: 18, style: "money" },
    { header: "Total", key: "total", width: 16, style: "money" },
    { header: "Collected at Check-in", key: "collected", width: 21, style: "money" },
    { header: "Payment Method", key: "method", width: 17 },
    { header: "Checked in by", key: "staff", width: 20 },
    { header: "Note", key: "note", width: 28 },
  ], data.checkins.map(checkin => ({
    checkedInAt: localExcelDate(checkin.checked_in_at), reference: checkin.booking.reference_no, branch: checkin.branch.name,
    type: formatEnum(checkin.booking.booking_type), customer: checkin.booking.parent_name, phone: checkin.booking.parent_phone ?? "",
    children: checkin.booking.child_count, bookingDate: localExcelDate(checkin.booking.booking_date),
    time: `${checkin.booking.start_time} – ${checkin.booking.end_time}`,
    subtotal: number(checkin.booking.subtotal ?? checkin.booking.total_price), discountType: formatEnum(checkin.booking.discount_type),
    discountValue: number(checkin.booking.discount_value), discount: number(checkin.booking.discount),
    externalDiscount: number(checkin.booking.external_discount), total: number(checkin.booking.total_price),
    collected: number(checkin.amount_collected), method: checkin.payment_method ? formatEnum(checkin.payment_method) : "",
    staff: checkin.staff.name, note: checkin.note ?? "",
  })));

  addDataSheet(workbook, "Booking Items", [
    { header: "Reference", key: "reference", width: 18 }, { header: "Branch", key: "branch", width: 22 },
    { header: "Item", key: "item", width: 28 }, { header: "Category", key: "category", width: 22 },
    { header: "Quantity", key: "quantity", width: 14, style: "number" }, { header: "Unit Price", key: "unitPrice", width: 16, style: "money" },
    { header: "Line Total", key: "lineTotal", width: 16, style: "money" },
  ], data.checkins.flatMap(checkin => checkin.booking.items.map(item => ({
    reference: checkin.booking.reference_no, branch: checkin.branch.name, item: item.item_name,
    category: formatEnum(item.item_category), quantity: number(item.quantity), unitPrice: number(item.unit_price), lineTotal: number(item.line_total),
  }))));

  addDataSheet(workbook, "Sales", [
    { header: "Sale Date", key: "createdAt", width: 22, style: "datetime" }, { header: "Sale No.", key: "saleNo", width: 20 },
    { header: "Receipt No.", key: "receiptNo", width: 20 }, { header: "Branch", key: "branch", width: 22 },
    { header: "Cashier", key: "cashier", width: 20 }, { header: "Payment Method", key: "method", width: 17 },
    { header: "Subtotal", key: "subtotal", width: 16, style: "money" }, { header: "Discount Type", key: "discountType", width: 17 },
    { header: "Discount Value (Rate / Amount)", key: "discountValue", width: 28, style: "decimal" }, { header: "Discount", key: "discount", width: 16, style: "money" },
    { header: "Total", key: "total", width: 16, style: "money" }, { header: "Amount Received", key: "received", width: 19, style: "money" },
    { header: "Change", key: "change", width: 16, style: "money" },
  ], data.sales.map(sale => ({
    createdAt: localExcelDate(sale.created_at), saleNo: sale.sale_no, receiptNo: sale.transaction?.receipt_no ?? "", branch: sale.branch.name,
    cashier: sale.cashier.name, method: formatEnum(sale.payment_method), subtotal: number(sale.subtotal), discountType: formatEnum(sale.discount_type),
    discountValue: number(sale.discount_value), discount: number(sale.discount), total: number(sale.total), received: number(sale.amount_received), change: number(sale.change_given),
  })));

  addDataSheet(workbook, "Sale Items", [
    { header: "Sale No.", key: "saleNo", width: 20 }, { header: "Branch", key: "branch", width: 22 },
    { header: "Product", key: "product", width: 28 }, { header: "Quantity", key: "quantity", width: 14, style: "number" },
    { header: "Unit Price", key: "unitPrice", width: 16, style: "money" }, { header: "Unit Cost", key: "unitCost", width: 16, style: "money" },
    { header: "Line Total", key: "lineTotal", width: 16, style: "money" }, { header: "Gross Profit", key: "profit", width: 16, style: "money" },
  ], data.sales.flatMap(sale => sale.items.map(item => ({
    saleNo: sale.sale_no, branch: sale.branch.name, product: item.product_name, quantity: number(item.quantity), unitPrice: number(item.unit_price),
    unitCost: number(item.unit_cost), lineTotal: number(item.line_total), profit: number(item.line_total) - number(item.quantity) * number(item.unit_cost),
  }))));

  addDataSheet(workbook, "Payments", [
    { header: "Paid At", key: "paidAt", width: 22, style: "datetime" }, { header: "Branch", key: "branch", width: 22 },
    { header: "Direction", key: "direction", width: 15 }, { header: "Source", key: "source", width: 15 },
    { header: "Source Reference", key: "sourceReference", width: 28 }, { header: "Method", key: "method", width: 15 },
    { header: "Amount", key: "amount", width: 17, style: "money" }, { header: "Reference", key: "reference", width: 24 },
    { header: "Recorded By", key: "staff", width: 20 }, { header: "Note", key: "note", width: 28 },
  ], data.payments.map(payment => ({
    paidAt: localExcelDate(payment.paid_at), branch: payment.branch.name, direction: formatEnum(payment.direction), source: formatEnum(payment.source),
    sourceReference: sourceReference(payment), method: formatEnum(payment.method), amount: number(payment.amount), reference: payment.reference ?? "",
    staff: payment.staff.name, note: payment.note ?? "",
  })));

  addDataSheet(workbook, "Expenses", [
    { header: "Date", key: "date", width: 22, style: "datetime" }, { header: "Branch", key: "branch", width: 22 },
    { header: "Expense Type", key: "type", width: 22 }, { header: "Description", key: "description", width: 36 },
    { header: "Amount", key: "amount", width: 17, style: "money" }, { header: "Recorded By", key: "staff", width: 20 },
  ], data.expenses.map(expense => ({
    date: localExcelDate(expense.incurred_at), branch: expense.branch.name, type: expense.expense_type.name,
    description: expense.description, amount: number(expense.amount), staff: expense.staff.name,
  })));

  addDataSheet(workbook, "Purchases", [
    { header: "Date", key: "date", width: 22, style: "datetime" }, { header: "Purchase No.", key: "purchaseNo", width: 20 },
    { header: "Branch", key: "branch", width: 22 }, { header: "Supplier", key: "supplier", width: 24 },
    { header: "Status", key: "status", width: 18 }, { header: "Total", key: "total", width: 17, style: "money" },
    { header: "Amount Paid", key: "paid", width: 17, style: "money" }, { header: "Balance Due", key: "balance", width: 17, style: "money" },
    { header: "Recorded By", key: "staff", width: 20 }, { header: "Note", key: "note", width: 28 },
  ], data.purchases.map(purchase => ({
    date: localExcelDate(purchase.purchased_at), purchaseNo: purchase.purchase_no, branch: purchase.branch.name, supplier: purchase.supplier.name,
    status: formatEnum(purchase.status), total: number(purchase.total), paid: number(purchase.amount_paid), balance: number(purchase.balance_due),
    staff: purchase.staff.name, note: purchase.note ?? "",
  })));

  addDataSheet(workbook, "Purchase Items", [
    { header: "Purchase No.", key: "purchaseNo", width: 20 }, { header: "Branch", key: "branch", width: 22 },
    { header: "Supplier", key: "supplier", width: 24 }, { header: "Product", key: "product", width: 28 },
    { header: "Quantity", key: "quantity", width: 14, style: "number" }, { header: "Unit Cost", key: "unitCost", width: 16, style: "money" },
    { header: "Selling Price", key: "sellingPrice", width: 17, style: "money" }, { header: "Line Total", key: "lineTotal", width: 17, style: "money" },
  ], data.purchases.flatMap(purchase => purchase.items.map(item => ({
    purchaseNo: purchase.purchase_no, branch: purchase.branch.name, supplier: purchase.supplier.name, product: item.product.name,
    quantity: number(item.quantity), unitCost: number(item.unit_cost), sellingPrice: number(item.selling_price), lineTotal: number(item.line_total),
  }))));

  addDataSheet(workbook, "Wastage", [
    { header: "Date", key: "date", width: 22, style: "datetime" }, { header: "Branch", key: "branch", width: 22 },
    { header: "Product", key: "product", width: 28 }, { header: "Quantity", key: "quantity", width: 14, style: "number" },
    { header: "Unit Cost", key: "unitCost", width: 16, style: "money" }, { header: "Loss", key: "loss", width: 17, style: "money" },
    { header: "Recorded By", key: "staff", width: 20 }, { header: "Note", key: "note", width: 30 },
  ], data.wastage.map(item => ({
    date: localExcelDate(item.created_at), branch: item.branch.name, product: item.product.name, quantity: number(item.quantity),
    unitCost: number(item.unit_cost), loss: number(item.quantity) * number(item.unit_cost), staff: item.staff.name, note: item.note ?? "",
  })));

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function pdfBuffer(document: PDFKit.PDFDocument) {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    document.on("data", chunk => chunks.push(Buffer.from(chunk)));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);
    document.end();
  });
}

export async function buildPdfReport(options: {
  data: ReportExportData;
  financial: FinancialReport;
  branchName: string;
  from: Date;
  to: Date;
  mode?: "day" | "month";
}) {
  const { financial, branchName, from, to, mode } = options;
  const document = new PDFDocument({
    size: "A4",
    layout: "landscape",
    margins: { top: 44, right: 38, bottom: 48, left: 38 },
    bufferPages: true,
    info: { Title: "JAS KIDS Financial & Operations Report", Author: "JAS KIDS POS" },
  });
  const pageWidth = document.page.width - document.page.margins.left - document.page.margins.right;
  const currency = (value: number) => `Rs. ${value.toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const shortMoney = (value: number) => value.toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pdfSafe = (value: string) => value.replaceAll("×", "x").replaceAll("—", "-").replaceAll("–", "-");
  const stackItems = (value: string) => {
    const cleaned = pdfSafe(value).trim();
    if (!cleaned || cleaned === "-") return "-";
    return cleaned.split(",").map(part => part.trim()).filter(Boolean).join("\n");
  };

  const singleDateFormatter = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Colombo", day: "2-digit", month: "short", year: "numeric" });
  const monthFormatter = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Colombo", month: "long", year: "numeric" });
  const sameDay = sriLankaDate.format(from) === sriLankaDate.format(to);
  const reportMode = mode ?? (sameDay ? "day" : "month");
  const reportTitle = reportMode === "month" ? "Monthly Financial Report" : "Daily Financial Report";
  const periodLabel = reportMode === "month"
    ? monthFormatter.format(from)
    : sameDay
      ? singleDateFormatter.format(from)
      : `${singleDateFormatter.format(from)} - ${singleDateFormatter.format(to)}`;

  const ensureSpace = (height: number) => {
    if (document.y + height > document.page.height - document.page.margins.bottom) document.addPage();
  };

  const section = (title: string, startNewPage = false) => {
    if (startNewPage) {
      document.addPage();
      document.y = document.page.margins.top;
    } else {
      ensureSpace(46);
      document.moveDown(0.75);
    }
    document
      .fillColor(`#${BRAND_DARK}`)
      .font("Helvetica-Bold")
      .fontSize(12.5)
      .text(title, document.page.margins.left, document.y, { width: pageWidth, align: "center" });
    document.moveDown(0.35);
    document
      .strokeColor(`#${BORDER}`)
      .lineWidth(1)
      .moveTo(document.page.margins.left, document.y)
      .lineTo(document.page.width - document.page.margins.right, document.y)
      .stroke();
    document.moveDown(0.5);
  };

  const table = (
    headers: string[],
    rows: string[][],
    widths: number[],
    aligns?: Array<"left" | "right" | "center">,
    totalRow?: string[],
  ) => {
    const headerHeight = 26;
    const fontSize = 9;
    const getAlign = (index: number) => aligns?.[index] ?? (index === 0 ? "left" : "right");
    const totalWidth = widths.reduce((sum, w) => sum + w, 0);

    const drawHeader = () => {
      const y = document.y;
      let x = document.page.margins.left;
      document.rect(x, y, totalWidth, headerHeight).fill(`#${BRAND}`);
      headers.forEach((headerText, index) => {
        document
          .fillColor("#FFFFFF")
          .font("Helvetica-Bold")
          .fontSize(8.8)
          .text(headerText, x + 6, y + 8, { width: widths[index] - 12, align: getAlign(index), lineBreak: false });
        x += widths[index];
      });
      document.y = y + headerHeight;
    };

    const drawDataRow = (values: string[], striped: boolean, isTotal = false) => {
      const fontName = isTotal ? "Helvetica-Bold" : "Helvetica";
      let rowHeight = isTotal ? 25 : 22;
      values.forEach((value, index) => {
        const measured = document.font(fontName).fontSize(fontSize).heightOfString(value || " ", { width: Math.max(18, widths[index] - 10) });
        if (measured + 12 > rowHeight) rowHeight = Math.ceil(measured + 12);
      });

      if (document.y + rowHeight + 4 > document.page.height - document.page.margins.bottom) {
        document.addPage();
        document.y = document.page.margins.top;
        drawHeader();
      }

      const y = document.y;
      let x = document.page.margins.left;
      if (isTotal) {
        document.rect(x, y, totalWidth, rowHeight).fill(`#${LIGHT}`);
        document
          .strokeColor(`#${BRAND}`)
          .lineWidth(1.1)
          .moveTo(document.page.margins.left, y)
          .lineTo(document.page.width - document.page.margins.right, y)
          .stroke();
      } else if (striped) {
        document.rect(x, y, totalWidth, rowHeight).fill("#F7FAF8");
      }
      values.forEach((value, index) => {
        const cellText = isTotal ? value : (value || "-");
        if (cellText) {
          document
            .fillColor(`#${BRAND_DARK}`)
            .font(fontName)
            .fontSize(fontSize)
            .text(cellText, x + 5, y + 6, { width: widths[index] - 10, align: getAlign(index) });
        }
        x += widths[index];
      });
      document
        .strokeColor(isTotal ? `#${BRAND}` : "#E3ECE8")
        .lineWidth(isTotal ? 1.1 : 0.7)
        .moveTo(document.page.margins.left, y + rowHeight)
        .lineTo(document.page.width - document.page.margins.right, y + rowHeight)
        .stroke();
      document.y = y + rowHeight;
    };

    drawHeader();
    if (!rows.length) {
      drawDataRow(["No records for this period", ...headers.slice(1).map(() => "")], false);
    } else {
      rows.forEach((row, idx) => drawDataRow(row, idx % 2 === 1));
      if (totalRow) {
        drawDataRow(totalRow, false, true);
      }
    }
  };

  // --- Page 1: Professional Header with JAS Kids Logo ---
  document.rect(0, 0, document.page.width, 6).fill(`#${BRAND}`);
  document.rect(0, 6, document.page.width, 84).fill("#F5FAF7");
  document.strokeColor(`#${BORDER}`).lineWidth(1).moveTo(0, 90).lineTo(document.page.width, 90).stroke();

  const logoPath = path.join(process.cwd(), "public", "Jaskids_Logo.png");
  let titleX = document.page.margins.left;
  if (fs.existsSync(logoPath)) {
    try {
      document.image(logoPath, document.page.margins.left, 22, { height: 46 });
      titleX = document.page.margins.left + 148;
    } catch {
      titleX = document.page.margins.left;
    }
  }

  document
    .fillColor(`#${BRAND_DARK}`)
    .font("Helvetica-Bold")
    .fontSize(15)
    .text(reportTitle, titleX, 26, { width: pageWidth - (titleX - document.page.margins.left) - 120 });
  document
    .fillColor(`#${BRAND}`)
    .font("Helvetica-Bold")
    .fontSize(9.5)
    .text(`${branchName}  |  ${periodLabel}`, titleX, 47, { width: pageWidth - (titleX - document.page.margins.left) - 120 });

  // Small Generated Date & Time in top-right corner
  document
    .fillColor("#6B7E76")
    .font("Helvetica")
    .fontSize(7.2)
    .text(`Generated: ${sriLankaDateTime.format(new Date())}`, document.page.margins.left, 16, {
      width: pageWidth,
      align: "right",
    });

  document.y = 108;

  // --- 3 Key Values (Hero Cards) ---
  const cards = [
    ["OVERALL INCOME", financial.summary.overall_income, "Playhouse + Birthday + Cafe Profit"],
    ["OPERATING PROFIT", financial.summary.operating_profit, "After Expenses & Wastage"],
    ["HAND-OVER CASH", financial.summary.hand_over_cash, "Counter Cash In - Cash Out"],
  ] as const;
  const cardGap = 10;
  const cardWidth = (pageWidth - cardGap * 2) / 3;
  cards.forEach(([label, value, subtitle], index) => {
    const x = document.page.margins.left + index * (cardWidth + cardGap);
    document.roundedRect(x, 108, cardWidth, 68, 6).fillAndStroke(index === 1 ? `#${LIGHT}` : "#FFFFFF", `#${BORDER}`);
    document.fillColor(`#${BRAND}`).font("Helvetica-Bold").fontSize(7.5).text(label, x + 10, 118, { width: cardWidth - 20 });
    document.fillColor(`#${BRAND_DARK}`).font("Helvetica-Bold").fontSize(13).text(currency(value), x + 10, 134, { width: cardWidth - 20, ellipsis: true });
    document.fillColor("#6B7E76").font("Helvetica").fontSize(7).text(subtitle, x + 10, 156, { width: cardWidth - 20, ellipsis: true });
  });
  document.y = 192;

  // --- Clean Incoming vs Outgoing Summary (Page 1) ---
  section("Incoming Summary", false);
  table(
    ["Incoming Category", "Amount"],
    [
      ["Playhouse Revenue", currency(financial.summary.playhouse_revenue)],
      ["Birthday Revenue", currency(financial.summary.birthday_revenue)],
      ["Cafe Profit (Sales - Cost)", currency(financial.summary.cafe_profit)],
      ["Overall Income", currency(financial.summary.overall_income)],
      ["Bank Transfer Received (Online + Card net)", currency(financial.summary.bank_transfer_total)],
    ],
    [pageWidth * 0.65, pageWidth * 0.35],
    ["left", "right"],
  );

  section("Outgoing Summary", false);
  table(
    ["Outgoing Category", "Amount"],
    [
      ["Branch Expenses", currency(financial.summary.expense_loss)],
      ["Wastage Loss", currency(financial.summary.wastage_loss)],
      ["Supplier Cash Paid", currency(financial.summary.supplier_cash_paid)],
      ["Total Discounts Given", currency(financial.summary.total_discounts)],
    ],
    [pageWidth * 0.65, pageWidth * 0.35],
    ["left", "right"],
  );

  // --- Each Detail Table Starts on a New Page ---
  const bookingsDiscTotal = financial.detailed_bookings.reduce((sum, b) => sum + b.discount, 0);
  const bookingsCounterTotal = financial.detailed_bookings.reduce((sum, b) => sum + b.paid_in_counter, 0);
  const bookingsBankTotal = financial.detailed_bookings.reduce((sum, b) => sum + b.bank_transfer, 0);

  section(`Bookings Summary (${financial.detailed_bookings.length})`, true);
  table(
    ["Ref No", "Type", "Name", "Phone", "Add-on Items", "Disc.", "Counter", "Bank"],
    financial.detailed_bookings.map(b => [
      pdfSafe(b.reference_no),
      pdfSafe(b.category),
      pdfSafe(b.parent_name),
      pdfSafe(b.parent_phone),
      stackItems(b.addon_items),
      shortMoney(b.discount),
      shortMoney(b.paid_in_counter),
      shortMoney(b.bank_transfer),
    ]),
    [pageWidth * 0.14, pageWidth * 0.09, pageWidth * 0.13, pageWidth * 0.12, pageWidth * 0.22, pageWidth * 0.08, pageWidth * 0.11, pageWidth * 0.11],
    ["left", "left", "left", "left", "left", "right", "right", "right"],
    [
      "TOTAL",
      `${financial.detailed_bookings.length}`,
      "",
      "",
      "",
      shortMoney(bookingsDiscTotal),
      shortMoney(bookingsCounterTotal),
      shortMoney(bookingsBankTotal),
    ],
  );

  const salesAmountTotal = financial.detailed_sales.reduce((sum, s) => sum + s.sales_amount, 0);
  const salesCostTotal = financial.detailed_sales.reduce((sum, s) => sum + s.cost, 0);
  const salesProfitTotal = financial.detailed_sales.reduce((sum, s) => sum + s.profit, 0);
  const salesCounterTotal = financial.detailed_sales.reduce((sum, s) => sum + s.paid_in_counter, 0);
  const salesBankTotal = financial.detailed_sales.reduce((sum, s) => sum + s.bank_transfer, 0);

  section(`Cafe & Item Sales (${financial.detailed_sales.length})`, true);
  table(
    ["Ref No", "Products & Qty", "Sales", "Cost", "Profit", "Counter", "Bank"],
    financial.detailed_sales.map(s => [
      pdfSafe(s.sale_no),
      stackItems(s.products),
      shortMoney(s.sales_amount),
      shortMoney(s.cost),
      shortMoney(s.profit),
      shortMoney(s.paid_in_counter),
      shortMoney(s.bank_transfer),
    ]),
    [pageWidth * 0.15, pageWidth * 0.29, pageWidth * 0.11, pageWidth * 0.11, pageWidth * 0.11, pageWidth * 0.115, pageWidth * 0.115],
    ["left", "left", "right", "right", "right", "right", "right"],
    [
      "TOTAL",
      `${financial.detailed_sales.length} sales`,
      shortMoney(salesAmountTotal),
      shortMoney(salesCostTotal),
      shortMoney(salesProfitTotal),
      shortMoney(salesCounterTotal),
      shortMoney(salesBankTotal),
    ],
  );

  if (financial.detailed_expenses.length > 0) {
    const expCounterTotal = financial.detailed_expenses.reduce((sum, e) => sum + e.paid_in_counter, 0);
    const expBankTotal = financial.detailed_expenses.reduce((sum, e) => sum + e.bank_transfer, 0);

    section(`Branch Expenses (${financial.detailed_expenses.length})`, true);
    table(
      ["Expense", "Description", "Counter", "Bank"],
      financial.detailed_expenses.map(e => [
        pdfSafe(e.expense_type),
        pdfSafe(e.description),
        shortMoney(e.paid_in_counter),
        shortMoney(e.bank_transfer),
      ]),
      [pageWidth * 0.22, pageWidth * 0.48, pageWidth * 0.15, pageWidth * 0.15],
      ["left", "left", "right", "right"],
      [
        "TOTAL",
        `${financial.detailed_expenses.length} expenses`,
        shortMoney(expCounterTotal),
        shortMoney(expBankTotal),
      ],
    );
  }

  const totalItemsQty = financial.items_sold_summary.reduce((sum, item) => sum + item.quantity, 0);
  const formatTotalQty = (value: number) => Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, "");

  section("Items Sold Summary (Bookings + Sales)", true);
  table(
    ["Item Name", "Total Qty"],
    financial.items_sold_summary.map(item => [
      pdfSafe(item.name),
      formatTotalQty(item.quantity),
    ]),
    [pageWidth * 0.72, pageWidth * 0.28],
    ["left", "right"],
    ["TOTAL ITEMS SOLD", formatTotalQty(totalItemsQty)],
  );

  const range = document.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    document.switchToPage(index);
    const savedBottomMargin = document.page.margins.bottom;
    document.page.margins.bottom = 0;
    document
      .strokeColor(`#${BORDER}`)
      .lineWidth(0.6)
      .moveTo(document.page.margins.left, document.page.height - 36)
      .lineTo(document.page.width - document.page.margins.right, document.page.height - 36)
      .stroke();
    document
      .fillColor("#71867D")
      .font("Helvetica")
      .fontSize(8)
      .text(`JAS KIDS POS  |  ${branchName}  |  ${periodLabel}`, document.page.margins.left, document.page.height - 28, { width: pageWidth * 0.72, lineBreak: false })
      .text(`Page ${index + 1} of ${range.count}`, document.page.margins.left + pageWidth * 0.72, document.page.height - 28, { width: pageWidth * 0.28, align: "right", lineBreak: false });
    document.page.margins.bottom = savedBottomMargin;
  }
  return pdfBuffer(document);
}
