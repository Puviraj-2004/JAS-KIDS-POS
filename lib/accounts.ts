import { BookingType, ItemCategory, PaymentDirection, PaymentMethod, PaymentSource, SaleStatus, StockMovementType } from "@prisma/client";
import { sriLankaDateBoundary } from "@/lib/date";
import { prisma } from "@/lib/prisma";

export function dateRange(url: URL) {
  const now = new Date();
  const defaultFrom = new Date(now.getFullYear(), now.getMonth(), 1);
  const fromValue = url.searchParams.get("from");
  const toValue = url.searchParams.get("to");
  const from = fromValue ? localDateBoundary(fromValue, false) : defaultFrom;
  const to = toValue ? localDateBoundary(toValue, true) : new Date();
  return {
    from: Number.isNaN(from.getTime()) ? defaultFrom : from,
    to: Number.isNaN(to.getTime()) ? new Date() : to,
  };
}

function localDateBoundary(value: string, endOfDay: boolean) {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return new Date(Number.NaN);
  return sriLankaDateBoundary(value, endOfDay);
}

function emptyBookingBreakdown() {
  return {
    online_playhouse: { amount: 0, count: 0 },
    walkin_playhouse: { amount: 0, count: 0 },
    online_birthday: { amount: 0, count: 0 },
    walkin_birthday: { amount: 0, count: 0 },
    unknown: { amount: 0, count: 0 },
  };
}

function bookingKey(type: BookingType) {
  if (type === BookingType.ONLINE_PLAYHOUSE) return "online_playhouse";
  if (type === BookingType.WALKIN_PLAYHOUSE) return "walkin_playhouse";
  if (type === BookingType.ONLINE_BIRTHDAY) return "online_birthday";
  if (type === BookingType.WALKIN_BIRTHDAY) return "walkin_birthday";
  return "unknown";
}

const ADDON_ITEM_CATEGORIES = new Set<ItemCategory>([
  ItemCategory.CAFE_ITEM,
  ItemCategory.BIRTHDAY_ITEM,
  ItemCategory.OTHER_ITEM,
]);

function formatQty(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, "");
}

function isBirthdayType(type: BookingType) {
  return type === BookingType.ONLINE_BIRTHDAY || type === BookingType.WALKIN_BIRTHDAY;
}

export async function financialData(branchId: string | null, from: Date, to: Date) {
  const branchWhere = branchId ? { branch_id: branchId } : {};
  const [checkins, sales, wastage, expenses, purchases, supplierPayments] = await Promise.all([
    prisma.checkIn.findMany({
      where: { ...branchWhere, status: "CHECKED_IN", checked_in_at: { gte: from, lte: to } },
      include: {
        booking: {
          select: {
            reference_no: true,
            booking_type: true,
            parent_name: true,
            parent_phone: true,
            total_price: true,
            amount_paid_at_import: true,
            discount: true,
            external_discount: true,
            items: {
              select: {
                item_name: true,
                item_category: true,
                quantity: true,
                line_total: true,
              },
            },
          },
        },
        payments: { where: { direction: PaymentDirection.INCOME }, select: { amount: true, method: true } },
      },
      orderBy: { checked_in_at: "asc" },
    }),
    prisma.sale.findMany({
      where: { ...branchWhere, status: SaleStatus.COMPLETED, created_at: { gte: from, lte: to } },
      select: {
        sale_no: true,
        total: true,
        discount: true,
        payment_method: true,
        created_at: true,
        payments: { where: { direction: PaymentDirection.INCOME }, select: { amount: true, method: true } },
        items: { select: { product_name: true, quantity: true, unit_cost: true, line_total: true } },
      },
      orderBy: { created_at: "asc" },
    }),
    prisma.stockMovement.findMany({
      where: { ...branchWhere, type: StockMovementType.WASTAGE, created_at: { gte: from, lte: to } },
      select: { quantity: true, unit_cost: true, created_at: true },
      orderBy: { created_at: "asc" },
    }),
    prisma.branchExpense.findMany({
      where: { ...branchWhere, incurred_at: { gte: from, lte: to } },
      include: {
        expense_type: { select: { name: true } },
        payments: {
          where: { direction: PaymentDirection.OUTGOING, source: PaymentSource.EXPENSE },
          select: { amount: true, method: true },
        },
      },
      orderBy: { incurred_at: "asc" },
    }),
    prisma.supplierPurchase.findMany({
      where: { ...branchWhere, purchased_at: { gte: from, lte: to } },
      select: { total: true, purchased_at: true },
      orderBy: { purchased_at: "asc" },
    }),
    prisma.payment.findMany({
      where: {
        ...branchWhere,
        direction: PaymentDirection.OUTGOING,
        source: PaymentSource.PURCHASE,
        paid_at: { gte: from, lte: to },
      },
      select: { amount: true, method: true },
    }),
  ]);

  const itemTotals = new Map<string, number>();
  const addItemCount = (name: string, quantity: number) => {
    const trimmed = name.trim();
    if (!trimmed || quantity <= 0) return;
    itemTotals.set(trimmed, (itemTotals.get(trimmed) ?? 0) + quantity);
  };

  const bookingBreakdown = emptyBookingBreakdown();
  let bookingCashIn = 0;
  let bookingBankIn = 0;

  const detailedBookings = checkins.map((checkin) => {
    const key = bookingKey(checkin.booking.booking_type);
    const hasPayments = checkin.payments.length > 0;
    const hasCardPayment = checkin.payments.some((payment) => payment.method === PaymentMethod.CARD);
    const prePaidOnline = Number(checkin.booking.amount_paid_at_import);

    let paidInCounter = 0;
    let bankTransfer = prePaidOnline;

    if (hasPayments) {
      for (const payment of checkin.payments) {
        const amt = Number(payment.amount);
        if (payment.method === PaymentMethod.CASH) paidInCounter += amt;
        else bankTransfer += amt;
      }
    } else if (checkin.payment_method === PaymentMethod.CASH) {
      paidInCounter += Number(checkin.amount_collected);
    } else {
      bankTransfer += Number(checkin.amount_collected);
    }

    const bookingAmount = hasCardPayment
      ? prePaidOnline + checkin.payments.reduce((sum, payment) => sum + Number(payment.amount), 0)
      : Number(checkin.booking.total_price);

    bookingBreakdown[key].amount += bookingAmount;
    bookingBreakdown[key].count += 1;
    bookingCashIn += paidInCounter;
    bookingBankIn += bankTransfer;

    const addonItems = checkin.booking.items.filter((item) => ADDON_ITEM_CATEGORIES.has(item.item_category));
    const addonMap = new Map<string, number>();
    for (const item of addonItems) {
      const qty = Number(item.quantity);
      addonMap.set(item.item_name, (addonMap.get(item.item_name) ?? 0) + qty);
      addItemCount(item.item_name, qty);
    }
    const addonLabel =
      addonMap.size > 0
        ? Array.from(addonMap.entries())
            .map(([name, qty]) => `${name} ×${formatQty(qty)}`)
            .join(", ")
        : "—";

    const discount = Number(checkin.booking.discount) + Number(checkin.booking.external_discount);

    return {
      reference_no: checkin.booking.reference_no,
      category: isBirthdayType(checkin.booking.booking_type) ? "Birthday" : "Playhouse",
      parent_name: checkin.booking.parent_name,
      parent_phone: checkin.booking.parent_phone ?? "—",
      addon_items: addonLabel,
      discount,
      paid_in_counter: paidInCounter,
      bank_transfer: bankTransfer,
      total: bookingAmount,
    };
  });

  let cafeRevenue = 0;
  let cafeCostOfGoods = 0;
  let saleCashIn = 0;
  let saleBankIn = 0;

  const detailedSales = sales.map((sale) => {
    const hasCardPayment = sale.payment_method === PaymentMethod.CARD && sale.payments.length > 0;
    const saleAmount = hasCardPayment
      ? sale.payments.reduce((paymentSum, payment) => paymentSum + Number(payment.amount), 0)
      : Number(sale.total);
    const saleCost = sale.items.reduce((itemSum, item) => itemSum + Number(item.quantity) * Number(item.unit_cost), 0);
    const saleProfit = saleAmount - saleCost;

    let paidInCounter = 0;
    let bankTransfer = 0;
    if (sale.payments.length > 0) {
      for (const payment of sale.payments) {
        const amt = Number(payment.amount);
        if (payment.method === PaymentMethod.CASH) paidInCounter += amt;
        else bankTransfer += amt;
      }
    } else if (sale.payment_method === PaymentMethod.CASH) {
      paidInCounter = saleAmount;
    } else {
      bankTransfer = saleAmount;
    }

    cafeRevenue += saleAmount;
    cafeCostOfGoods += saleCost;
    saleCashIn += paidInCounter;
    saleBankIn += bankTransfer;

    const productMap = new Map<string, number>();
    for (const item of sale.items) {
      const qty = Number(item.quantity);
      productMap.set(item.product_name, (productMap.get(item.product_name) ?? 0) + qty);
      addItemCount(item.product_name, qty);
    }

    return {
      sale_no: sale.sale_no,
      products: Array.from(productMap.entries())
        .map(([name, qty]) => `${name} ×${formatQty(qty)}`)
        .join(", "),
      sales_amount: saleAmount,
      cost: saleCost,
      profit: saleProfit,
      paid_in_counter: paidInCounter,
      bank_transfer: bankTransfer,
    };
  });

  let expenseCashOut = 0;
  let expenseBankOut = 0;

  const detailedExpenses = expenses.map((expense) => {
    const amount = Number(expense.amount);
    const method = expense.payments[0]?.method ?? PaymentMethod.CASH;
    const paidInCounter = method === PaymentMethod.CASH ? amount : 0;
    const bankTransfer = method === PaymentMethod.CASH ? 0 : amount;
    expenseCashOut += paidInCounter;
    expenseBankOut += bankTransfer;

    return {
      expense_type: expense.expense_type.name,
      description: expense.description,
      amount,
      payment_method: method,
      paid_in_counter: paidInCounter,
      bank_transfer: bankTransfer,
    };
  });

  const supplierCashPaid = supplierPayments
    .filter((payment) => payment.method === PaymentMethod.CASH)
    .reduce((sum, payment) => sum + Number(payment.amount), 0);
  const supplierBankPaid = supplierPayments
    .filter((payment) => payment.method !== PaymentMethod.CASH)
    .reduce((sum, payment) => sum + Number(payment.amount), 0);

  const cafeProfit = cafeRevenue - cafeCostOfGoods;
  const bookingDiscounts = checkins.reduce((sum, checkin) => sum + Number(checkin.booking.discount) + Number(checkin.booking.external_discount), 0);
  const saleDiscounts = sales.reduce((sum, sale) => sum + Number(sale.discount), 0);
  const wastageLoss = wastage.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unit_cost ?? 0), 0);
  const expenseLoss = expenses.reduce((sum, item) => sum + Number(item.amount), 0);
  const supplierPurchaseCost = purchases.reduce((sum, purchase) => sum + Number(purchase.total), 0);
  const playhouseRevenue = bookingBreakdown.online_playhouse.amount + bookingBreakdown.walkin_playhouse.amount;
  const birthdayRevenue = bookingBreakdown.online_birthday.amount + bookingBreakdown.walkin_birthday.amount;

  // Overall Income includes Cafe Profit (NOT gross cafe sales amount)
  const overallIncome = playhouseRevenue + birthdayRevenue + bookingBreakdown.unknown.amount + cafeProfit;
  const overallExpenses = wastageLoss + expenseLoss;
  const operatingProfit = overallIncome - overallExpenses;

  // Cash Drawer (Hand-Over Cash): physical cash in minus physical cash paid out (excludes non-cash wastage)
  const cashIn = bookingCashIn + saleCashIn;
  const cashOut = expenseCashOut + supplierCashPaid;
  const handOverCash = cashIn - cashOut;
  const bankTransferTotal = bookingBankIn + saleBankIn;

  const itemsSoldSummary = Array.from(itemTotals.entries())
    .map(([name, quantity]) => ({ name, quantity }))
    .sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name));

  return {
    summary: {
      gross_amount: overallIncome + bookingDiscounts + saleDiscounts,
      total_discounts: bookingDiscounts + saleDiscounts,
      booking_discounts: bookingDiscounts,
      sale_discounts: saleDiscounts,
      overall_income: overallIncome,
      overall_expenses: overallExpenses,
      net_revenue: operatingProfit,
      operating_profit: operatingProfit,
      playhouse_revenue: playhouseRevenue,
      birthday_revenue: birthdayRevenue,
      cafe_revenue: cafeRevenue,
      cafe_cost_of_goods: cafeCostOfGoods,
      cafe_profit: cafeProfit,
      wastage_loss: wastageLoss,
      expense_loss: expenseLoss,
      supplier_purchase_cost: supplierPurchaseCost,
      cash_in: cashIn,
      cash_out: cashOut,
      supplier_cash_paid: supplierCashPaid,
      supplier_bank_paid: supplierBankPaid,
      expense_cash_paid: expenseCashOut,
      expense_bank_paid: expenseBankOut,
      hand_over_cash: handOverCash,
      bank_transfer_total: bankTransferTotal,
    },
    booking_breakdown: bookingBreakdown,
    detailed_bookings: detailedBookings,
    detailed_sales: detailedSales,
    detailed_expenses: detailedExpenses,
    items_sold_summary: itemsSoldSummary,
    counts: {
      bookings: checkins.length,
      sales: sales.length,
      wastage_records: wastage.length,
      expenses: expenses.length,
      supplier_purchases: purchases.length,
    },
  };
}
