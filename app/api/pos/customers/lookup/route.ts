import { NextRequest, NextResponse } from "next/server";
import { Role } from "@prisma/client";
import { getCurrentStaff } from "@/lib/auth";
import { formatDateOnly } from "@/lib/date";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

function normalizeSriLankaDigits(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("94") && digits.length >= 11) {
    return `0${digits.slice(2)}`;
  }
  if (digits.length === 9 && digits.startsWith("7")) {
    return `0${digits}`;
  }
  return digits;
}

export async function GET(request: NextRequest) {
  const staff = await getCurrentStaff(request);
  if (!staff) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const rawPhone = new URL(request.url).searchParams.get("phone")?.trim() ?? "";
  const phoneDigits = rawPhone.replace(/\D/g, "");
  if (phoneDigits.length < 7) {
    return NextResponse.json({ success: true, found: false, customer: null });
  }

  const isSuperAdmin = staff.role === Role.SUPER_ADMIN;
  if (!isSuperAdmin && !staff.branch_id) {
    return NextResponse.json({ success: false, error: "No branch is assigned to your account." }, { status: 403 });
  }

  const branchFilter = isSuperAdmin ? {} : { branch_id: staff.branch_id! };
  const normalizedTarget = normalizeSriLankaDigits(rawPhone);
  const tailDigits = normalizedTarget.slice(-9);

  const phoneVariants = Array.from(
    new Set(
      [rawPhone, phoneDigits, normalizedTarget, tailDigits, tailDigits ? `0${tailDigits}` : ""]
        .filter((value) => value.length >= 7),
    ),
  );

  const bookings = await prisma.booking.findMany({
    where: {
      ...branchFilter,
      parent_phone: { not: null },
      OR: phoneVariants.map((variant) => ({
        parent_phone: { contains: variant, mode: "insensitive" },
      })),
    },
    select: {
      id: true,
      parent_name: true,
      parent_phone: true,
      baby_name: true,
      child_count: true,
      booking_date: true,
      imported_at: true,
      children: {
        select: { name: true, position: true },
        orderBy: { position: "asc" },
      },
    },
    orderBy: [{ imported_at: "desc" }, { booking_date: "desc" }],
    take: 25,
  });

  // Prefer exact normalized phone match when available
  const exactMatches = bookings.filter((booking) => {
    if (!booking.parent_phone) return false;
    const storedNormalized = normalizeSriLankaDigits(booking.parent_phone);
    return storedNormalized === normalizedTarget || (tailDigits.length === 9 && storedNormalized.endsWith(tailDigits));
  });

  const matchedBookings = exactMatches.length > 0 ? exactMatches : bookings;
  if (matchedBookings.length === 0) {
    return NextResponse.json({ success: true, found: false, customer: null });
  }

  const latest = matchedBookings[0];
  const parentName =
    matchedBookings.find((b) => b.parent_name && b.parent_name.trim().toLowerCase() !== "walk-in customer")?.parent_name?.trim() ||
    latest.parent_name?.trim() ||
    "";

  const seenChildren = new Set<string>();
  const childNames: string[] = [];
  for (const booking of matchedBookings) {
    for (const child of booking.children) {
      const cleaned = child.name.trim();
      if (cleaned && !seenChildren.has(cleaned.toLowerCase())) {
        seenChildren.add(cleaned.toLowerCase());
        childNames.push(cleaned);
      }
    }
    const baby = booking.baby_name?.trim();
    if (baby && !seenChildren.has(baby.toLowerCase())) {
      seenChildren.add(baby.toLowerCase());
      childNames.push(baby);
    }
  }

  return NextResponse.json({
    success: true,
    found: true,
    customer: {
      parent_name: parentName,
      parent_phone: latest.parent_phone ?? rawPhone,
      child_names: childNames.slice(0, 6),
      last_child_count: Math.max(1, latest.child_count || 1),
      total_visits: matchedBookings.length,
      last_visit_date: formatDateOnly(latest.booking_date),
    },
  });
}
