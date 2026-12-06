import { Role } from "@prisma/client";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentStaff } from "@/lib/auth";
import { todaySriLanka } from "@/lib/date";
import { prisma } from "@/lib/prisma";
import CustomerPhoneSearch from "./CustomerPhoneSearch";
import CustomerReport from "./CustomerReport";

export default async function CustomersPage() {
  const staff = await getCurrentStaff(new Request("http://localhost", { headers: await headers() }));
  if (!staff) redirect("/login");

  const canSelectBranch = staff.role === Role.SUPER_ADMIN;
  const assignedBranch = staff.role === Role.BRANCH_ADMIN ? staff.branch_id : null;
  const canExport = canSelectBranch || Boolean(assignedBranch);
  const branches = canExport ? await prisma.branch.findMany({
    where: assignedBranch ? { id: assignedBranch } : undefined,
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  }) : [];

  return <CustomerPhoneSearch report={canExport && (canSelectBranch || branches.length > 0) ? (
    <CustomerReport branches={branches} canSelectBranch={canSelectBranch} today={todaySriLanka()} />
  ) : null} />;
}
