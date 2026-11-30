import { NextRequest, NextResponse } from "next/server";
import { getCurrentStaff } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Role } from "@prisma/client";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const staff = await getCurrentStaff(request);
  if (!staff) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const rawPhone = searchParams.get("phone")?.trim() ?? "";
  // Strip non-digit characters for matching
  const phoneDigits = rawPhone.replace(/\D/g, "");

  if (!phoneDigits || phoneDigits.length < 3) {
    return NextResponse.json({
      success: false,
      error: "Please enter at least 3 digits of a phone number to search.",
    }, { status: 400 });
  }

  const isSuperAdmin = staff.role === Role.SUPER_ADMIN;

  // Strict branch restriction for Branch Admin and Cashier
  if (!isSuperAdmin && !staff.branch_id) {
    return NextResponse.json({
      success: false,
      error: "No branch is assigned to your account.",
    }, { status: 403 });
  }

  const branchFilter = isSuperAdmin ? {} : { branch_id: staff.branch_id! };

  // Common Sri Lanka mobile prefix variations (e.g., 077... vs 77... vs +9477...)
  const phoneVariants: string[] = [rawPhone, phoneDigits];
  if (phoneDigits.startsWith("0")) {
    phoneVariants.push(phoneDigits.slice(1));
  } else if (phoneDigits.startsWith("94") && phoneDigits.length > 9) {
    phoneVariants.push(phoneDigits.slice(2));
    phoneVariants.push(`0${phoneDigits.slice(2)}`);
  }

  const uniqueVariants = Array.from(new Set(phoneVariants.filter(Boolean)));

  const bookings = await prisma.booking.findMany({
    where: {
      ...branchFilter,
      OR: uniqueVariants.map((variant) => ({
        parent_phone: {
          contains: variant,
          mode: "insensitive",
        },
      })),
    },
    include: {
      branch: {
        select: {
          id: true,
          name: true,
        },
      },
      checkin: {
        select: {
          id: true,
          checked_in_at: true,
          walked_out_at: true,
          amount_collected: true,
          status: true,
        },
      },
      children: {
        select: {
          id: true,
          name: true,
          age_category: true,
          position: true,
        },
        orderBy: {
          position: "asc",
        },
      },
    },
    orderBy: [
      { booking_date: "desc" },
      { start_time: "desc" },
    ],
    take: 100,
  });

  // Group by customer (normalize phone)
  type CustomerSummary = {
    parent_name: string;
    parent_phone: string;
    baby_names: string[];
    children_count: number;
    branch_names: string[];
    total_bookings: number;
    latest_booking_date: string;
    bookings: typeof bookings;
  };

  const customerMap = new Map<string, CustomerSummary>();

  for (const b of bookings) {
    const key = (b.parent_phone?.replace(/\D/g, "") || b.parent_name).toLowerCase();
    const existing = customerMap.get(key);

    const childNames: string[] = [];
    if (b.baby_name) childNames.push(b.baby_name);
    if (b.children && b.children.length > 0) {
      for (const ch of b.children) {
        if (ch.name && !childNames.includes(ch.name)) {
          childNames.push(ch.name);
        }
      }
    }

    if (!existing) {
      customerMap.set(key, {
        parent_name: b.parent_name,
        parent_phone: b.parent_phone || rawPhone,
        baby_names: childNames,
        children_count: Math.max(b.child_count, childNames.length),
        branch_names: [b.branch.name],
        total_bookings: 1,
        latest_booking_date: b.booking_date.toISOString().slice(0, 10),
        bookings: [b],
      });
    } else {
      existing.total_bookings += 1;
      existing.bookings.push(b);
      for (const name of childNames) {
        if (!existing.baby_names.includes(name)) {
          existing.baby_names.push(name);
        }
      }
      if (!existing.branch_names.includes(b.branch.name)) {
        existing.branch_names.push(b.branch.name);
      }
    }
  }

  const customers = Array.from(customerMap.values());

  return NextResponse.json({
    success: true,
    count: customers.length,
    total_bookings: bookings.length,
    searched_phone: rawPhone,
    customers,
  });
}
