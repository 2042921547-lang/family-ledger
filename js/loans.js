import { addMonths, parseLocalDate } from "./money.js";

function assertLoanInput({
  principalCents,
  annualRate,
  termMonths,
  startDate,
  firstPaymentDate,
  repaymentMethod,
}) {
  if (!Number.isInteger(principalCents) || principalCents <= 0) {
    throw new Error("借款本金必须是大于零的整数分");
  }
  if (!Number.isFinite(annualRate) || annualRate < 0) {
    throw new Error("年利率不能为负");
  }
  if (!Number.isInteger(termMonths) || termMonths <= 0) {
    throw new Error("借款期限必须大于零");
  }
  if (parseLocalDate(firstPaymentDate) < parseLocalDate(startDate)) {
    throw new Error("首次还款日期不能早于借款开始日期");
  }
  if (!["equal_payment", "equal_principal", "interest_only"].includes(repaymentMethod)) {
    throw new Error("不支持的还款方式");
  }
}

export function generateRepaymentSchedule({
  principalCents,
  annualRate,
  termMonths,
  startDate,
  firstPaymentDate,
  repaymentMethod = "equal_payment",
}) {
  assertLoanInput({
    principalCents,
    annualRate,
    termMonths,
    startDate,
    firstPaymentDate,
    repaymentMethod,
  });

  const monthlyRate = Number(annualRate) / 12;
  let remaining = principalCents;
  let fixedPayment = 0;
  let fixedPrincipal = 0;

  if (repaymentMethod === "equal_payment") {
    if (monthlyRate === 0) {
      fixedPayment = Math.round(principalCents / termMonths);
    } else {
      const factor = (1 + monthlyRate) ** termMonths;
      fixedPayment = Math.round((principalCents * monthlyRate * factor) / (factor - 1));
    }
  }

  if (repaymentMethod === "equal_principal") {
    fixedPrincipal = Math.round(principalCents / termMonths);
  }

  const schedule = [];
  for (let index = 0; index < termMonths; index += 1) {
    const isLast = index === termMonths - 1;
    let principal = 0;
    let interest = Math.round(remaining * monthlyRate);

    if (repaymentMethod === "equal_payment") {
      principal = isLast ? remaining : Math.min(remaining, Math.max(0, fixedPayment - interest));
    } else if (repaymentMethod === "equal_principal") {
      principal = isLast ? remaining : Math.min(remaining, fixedPrincipal);
    } else if (repaymentMethod === "interest_only") {
      principal = isLast ? remaining : 0;
    }

    principal = Math.max(0, Math.min(remaining, principal));
    if (isLast && principal !== remaining) principal = remaining;
    interest = Math.max(0, interest);
    const payment = principal + interest;
    remaining -= principal;

    schedule.push({
      sequence: index + 1,
      dueDate: addMonths(firstPaymentDate, index),
      paymentCents: payment,
      principalCents: principal,
      interestCents: interest,
      remainingPrincipalCents: remaining,
      status: "planned",
      entryId: null,
    });
  }

  const principalTotal = schedule.reduce((sum, item) => sum + item.principalCents, 0);
  if (principalTotal !== principalCents) {
    schedule[schedule.length - 1].principalCents += principalCents - principalTotal;
    schedule[schedule.length - 1].remainingPrincipalCents = 0;
    schedule[schedule.length - 1].paymentCents =
      schedule[schedule.length - 1].principalCents +
      schedule[schedule.length - 1].interestCents;
  }
  return schedule;
}

export function createLoanCard(state, input) {
  const schedule = generateRepaymentSchedule(input);
  const now = new Date().toISOString();
  const loan = {
    id: crypto.randomUUID(),
    name: input.name,
    lender: input.lender || "",
    loanType: input.loanType || "other",
    principalCents: input.principalCents,
    annualRate: Number(input.annualRate || 0),
    termMonths: input.termMonths,
    startDate: input.startDate,
    firstPaymentDate: input.firstPaymentDate,
    paymentDay: new Date(input.firstPaymentDate).getDate(),
    repaymentMethod: input.repaymentMethod || "equal_payment",
    paymentAccountId: input.paymentAccountId || "bank",
    liabilityAccountId: input.liabilityAccountId || "loan",
    status: "active",
    remainingPrincipalCents: input.principalCents,
    generatedSchedule: schedule,
    notes: input.notes || "",
    createdAt: now,
    updatedAt: now,
  };
  state.loans.push(loan);
  return loan;
}

export function getLoanSummary(loan, loanPayments = []) {
  const payments = loanPayments.filter((payment) => payment.loanId === loan.id);
  const paidPrincipalCents = payments.reduce((sum, item) => sum + item.principalCents, 0);
  const paidInterestCents = payments.reduce((sum, item) => sum + item.interestCents, 0);
  const totalFeesCents = payments.reduce((sum, item) => sum + item.feeCents, 0);
  const paidPaymentCents = payments.reduce((sum, item) => sum + item.paymentCents, 0);
  const remainingPrincipalCents = Math.max(
    0,
    loan.remainingPrincipalCents ?? loan.principalCents - paidPrincipalCents,
  );
  const nextPayment =
    (loan.generatedSchedule || []).find((item) => ["planned", "partial"].includes(item.status)) ||
    null;
  const monthsRemaining = (loan.generatedSchedule || []).filter((item) =>
    ["planned", "partial"].includes(item.status),
  ).length;

  return {
    originalPrincipalCents: loan.principalCents,
    remainingPrincipalCents,
    totalInterestCents: (loan.generatedSchedule || []).reduce(
      (sum, item) => sum + item.interestCents,
      0,
    ),
    totalFeesCents,
    paidPaymentCents,
    paidPrincipalCents,
    paidInterestCents,
    progressPercent:
      loan.principalCents > 0
        ? Math.min(100, Math.round((paidPrincipalCents / loan.principalCents) * 100))
        : 0,
    nextPayment,
    monthsRemaining,
  };
}

export function getNextPayment(loan, date) {
  return (
    (loan.generatedSchedule || []).find(
      (item) =>
        ["planned", "partial"].includes(item.status) &&
        item.dueDate >= date,
    ) || null
  );
}

export function getLoanProjection(loans, startDate, endDate) {
  let paymentCents = 0;
  let principalCents = 0;
  let interestCents = 0;
  for (const loan of loans) {
    if (loan.status === "cancelled" || loan.status === "paused") continue;
    for (const item of loan.generatedSchedule || []) {
      if (
        ["planned", "partial"].includes(item.status) &&
        item.dueDate >= startDate &&
        item.dueDate <= endDate
      ) {
        paymentCents += item.paymentCents;
        principalCents += item.principalCents;
        interestCents += item.interestCents;
      }
    }
  }
  return { paymentCents, principalCents, interestCents };
}

export function markFutureScheduleSkipped(loan, fromDate) {
  for (const item of loan.generatedSchedule || []) {
    if (item.dueDate >= fromDate && ["planned", "partial"].includes(item.status)) {
      item.status = "skipped";
    }
  }
}
