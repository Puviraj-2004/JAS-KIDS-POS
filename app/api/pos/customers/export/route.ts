import { CheckInStatus, Role } from "@prisma/client";
import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { getCurrentStaff } from "@/lib/auth";
import { buildCustomerReportPdf } from "@/lib/customer-report-pdf";
import { formatSriLankaDateTime, parseDateOnly, sriLankaDateBoundary } from "@/lib/date";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isDateOnly(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = parseDateOnly(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function phoneKey(phone: string) {
  const digits = phone.replace(/\D/g, "");
  const sriLankanNumber = digits.match(/^(?:0094|94|0)?([1-9]\d{8})$/);
  return sriLankanNumber?.[1] ?? digits;
}

type CustomerRow = {
  name: string;
  phone: string;
  branches: Set<string>;
  lastCheckIn: Date;
  bookingCount: number;
};

const columns = [
  { header: "Customer Name", width: 30 },
  { header: "Phone Number", width: 22, style: { numFmt: "@" } },
  { header: "Branch(es)", width: 36 },
  { header: "Last Check-in", width: 26 },
  { header: "Bookings in Selected Period", width: 30 },
];

type ExportRow = [string, string, string, string, number];

async function buildExcelReport(rows: ExportRow[]) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Customers", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = columns;
  sheet.autoFilter = "A1:E1";
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF087454" } };
  sheet.addRows(rows);
  return workbook.xlsx.writeBuffer();
}

export async function GET(request: Request) {
  const staff = await getCurrentStaff(request);
  if (!staff) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (staff.role !== Role.SUPER_ADMIN && (staff.role !== Role.BRANCH_ADMIN || !staff.branch_id)) {
    return NextResponse.json({ error: "You do not have access to export customer reports." }, { status: 403 });
  }

  const params = new URL(request.url).searchParams;
  const format = params.get("format") ?? "xlsx";
  if (format !== "xlsx" && format !== "pdf") {
    return NextResponse.json({ error: "Select Excel or PDF." }, { status: 400 });
  }
  const requestedBranch = params.get("branch_id");
  const branchId = staff.role === Role.SUPER_ADMIN ? requestedBranch : staff.branch_id;
  if (staff.role === Role.BRANCH_ADMIN && requestedBranch !== null && requestedBranch !== branchId) {
    return NextResponse.json({ error: "You can export customers from your assigned branch only." }, { status: 403 });
  }
  if (branchId !== null && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(branchId)) {
    return NextResponse.json({ error: "Select a valid branch." }, { status: 400 });
  }

  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  if (!isDateOnly(from) || !isDateOnly(to) || from > to) {
    return NextResponse.json({ error: "Select a valid start and end date." }, { status: 400 });
  }

  try {
    const branch = branchId ? await prisma.branch.findUnique({ where: { id: branchId }, select: { name: true } }) : null;
    if (branchId && !branch) return NextResponse.json({ error: "Branch not found." }, { status: 404 });

    const branchScope = branchId ? { branch_id: branchId } : {};
    const checkIns = await prisma.checkIn.findMany({
      where: {
        ...branchScope,
        status: CheckInStatus.CHECKED_IN,
        checked_in_at: { gte: sriLankaDateBoundary(from, false), lte: sriLankaDateBoundary(to, true) },
        booking: { ...branchScope, parent_phone: { not: null } },
      },
      select: {
        checked_in_at: true,
        branch: { select: { name: true } },
        booking: { select: { parent_name: true, parent_phone: true } },
      },
      orderBy: [{ checked_in_at: "desc" }, { id: "desc" }],
    });

    const customers = new Map<string, CustomerRow>();
    for (const checkIn of checkIns) {
      const phone = checkIn.booking.parent_phone?.trim() ?? "";
      const key = phoneKey(phone);
      if (!key) continue;

      const customer = customers.get(key);
      if (customer) {
        customer.branches.add(checkIn.branch.name);
        customer.bookingCount++;
      } else {
        customers.set(key, {
          name: checkIn.booking.parent_name,
          phone,
          branches: new Set([checkIn.branch.name]),
          lastCheckIn: checkIn.checked_in_at,
          bookingCount: 1,
        });
      }
    }

    const rows = Array.from(customers.values(), (customer): ExportRow => [
      customer.name,
      customer.phone,
      Array.from(customer.branches).sort().join(", "),
      formatSriLankaDateTime(customer.lastCheckIn),
      customer.bookingCount,
    ]);

    const buffer = format === "pdf"
      ? await buildCustomerReportPdf({ headers: columns.map(column => column.header), rows, branch: branch?.name ?? "All Branches", from, to })
      : await buildExcelReport(rows);
    const branchName = branch?.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
      || (branchId ? "branch" : "all-branches");
    const filename = "customer-report-" + branchName + "-" + from + "-to-" + to + "." + format;
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="' + filename + '"',
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("Customer report export failed", error);
    return NextResponse.json({ error: "Customer report could not be downloaded. Please try again." }, { status: 500 });
  }
}
