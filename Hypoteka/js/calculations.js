(function (global) {
  'use strict';

  const ns = global.Mortgage360 = global.Mortgage360 || {};
  const rules = ns.NBS_RULES;
  const cfg = ns.APP_CONFIG;
  const n = (value, fallback = 0) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const clamp = (value, min, max) => Math.min(max, Math.max(min, n(value)));

  function calculateMonthlyPayment(principal, annualRate, months) {
    const P = n(principal);
    const count = Math.floor(n(months));
    const rate = n(annualRate);
    if (P < 0 || rate < 0 || count <= 0) throw new RangeError('Istina a sadzba nesmú byť záporné a počet splátok musí byť kladný.');
    if (P === 0) return 0;
    if (rate === 0) return P / count;
    const r = rate / 100 / 12;
    const factor = Math.pow(1 + r, count);
    return P * r * factor / (factor - 1);
  }

  function generateAmortizationSchedule(principal, annualRate, months, options = {}) {
    const P = n(principal);
    const count = Math.floor(n(months));
    if (P < 0 || n(annualRate) < 0 || count <= 0) throw new RangeError('Neplatné parametre amortizácie.');
    let balance = P;
    let payment = calculateMonthlyPayment(P, annualRate, count);
    let totalInterest = 0;
    let totalPrincipal = 0;
    const rows = [];
    const startYear = Math.max(1, Math.floor(n(options.startYear, 1)));
    const strategy = options.strategy || 'shorten';
    for (let month = 1; month <= count && balance > 0.005; month += 1) {
      const monthlyRate = n(annualRate) / 100 / 12;
      const interest = balance * monthlyRate;
      const scheduledPrincipal = Math.min(balance, Math.max(0, payment - interest));
      let extra = month >= (startYear - 1) * 12 + 1 ? Math.max(0, n(options.monthlyExtra)) : 0;
      if (month === (startYear - 1) * 12 + 1) extra += Math.max(0, n(options.lumpSum));
      if (month >= startYear * 12 && month % 12 === 0) extra += Math.max(0, n(options.annualExtra));
      extra = Math.min(extra, Math.max(0, balance - scheduledPrincipal));
      const principalPaid = scheduledPrincipal + extra;
      balance = Math.max(0, balance - principalPaid);
      totalInterest += interest;
      totalPrincipal += principalPaid;
      rows.push({ month, year: Math.ceil(month / 12), payment: scheduledPrincipal + interest, principal: principalPaid, scheduledPrincipal, interest, extra, balance, cumulativePrincipal: totalPrincipal, cumulativeInterest: totalInterest });
      if (strategy === 'reduce' && extra > 0 && balance > 0) {
        payment = calculateMonthlyPayment(balance, annualRate, count - month);
      }
    }
    return { rows, monthlyPayment: calculateMonthlyPayment(P, annualRate, count), totalInterest, totalPaid: totalInterest + P, months: rows.length, finalPayment: rows.length ? rows[rows.length - 1].payment + rows[rows.length - 1].extra : 0 };
  }

  function summarizeAmortization(rows) {
    const years = new Map();
    rows.forEach((row) => {
      const current = years.get(row.year) || { year: row.year, payment: 0, principal: 0, interest: 0, extra: 0, balance: row.balance };
      current.payment += row.payment;
      current.principal += row.principal;
      current.interest += row.interest;
      current.extra += row.extra;
      current.balance = row.balance;
      years.set(row.year, current);
    });
    return Array.from(years.values());
  }

  function calculateLTV(loan, bankValue) {
    const value = n(bankValue);
    if (value <= 0) return { value: 0, status: 'invalid', standardOwnFunds: 0, exceptionOwnFunds: 0 };
    const ltv = n(loan) / value * 100;
    const status = ltv <= rules.ltv.standard.value ? 'safe' : ltv <= rules.ltv.exception.value ? 'exception' : 'fail';
    return { value: ltv, status, standardOwnFunds: value * (1 - rules.ltv.standard.value / 100), exceptionOwnFunds: value * (1 - rules.ltv.exception.value / 100) };
  }

  function calculateDTILimit(age, termYears) {
    const applicantAge = Math.max(18, Math.floor(n(age)));
    if (applicantAge <= 40 || applicantAge + n(termYears) <= 65) return rules.dti.baseLimit;
    if (applicantAge >= 60) return rules.dti.ageLimits[60];
    return rules.dti.ageLimits[applicantAge] || rules.dti.baseLimit;
  }

  function calculateDTI(applicants, termYears, totalDebt) {
    const details = (applicants || []).map((a) => {
      const annualIncome = Math.max(0, n(a.acceptedIncome !== undefined ? a.acceptedIncome : a.netIncome + n(a.otherIncome) * n(a.acceptedOtherPercent, 100) / 100)) * 12;
      const limit = calculateDTILimit(a.age, termYears);
      return { age: n(a.age), annualIncome, limit, capacity: annualIncome * limit };
    });
    const annualIncome = details.reduce((sum, item) => sum + item.annualIncome, 0);
    const maxDebt = details.reduce((sum, item) => sum + item.capacity, 0);
    const debt = Math.max(0, n(totalDebt));
    const weightedLimit = annualIncome > 0 ? maxDebt / annualIncome : 0;
    return { value: annualIncome > 0 ? debt / annualIncome : Infinity, weightedLimit, maxDebt, remainingCapacity: maxDebt - debt, exceedsBy: Math.max(0, debt - maxDebt), minimumIncome: weightedLimit > 0 ? debt / weightedLimit / 12 : Infinity, details, passes: debt <= maxDebt && annualIncome > 0 };
  }

  function calculateLivingMinimum(adults, children) {
    const adultCount = Math.max(0, Math.floor(n(adults)));
    const childCount = Math.max(0, Math.floor(n(children)));
    if (adultCount === 0) return childCount * rules.livingMinimum.dependentChild;
    return rules.livingMinimum.firstAdult + Math.max(0, adultCount - 1) * rules.livingMinimum.additionalAdult + childCount * rules.livingMinimum.dependentChild;
  }

  function calculateStressInterestRate(rate, fixYears, fullTermFixed, disableStress) {
    const base = Math.max(0, n(rate));
    if (fullTermFixed && disableStress) return base;
    const increment = n(fixYears) > rules.dsti.longFixYears ? rules.dsti.longFixShockPoints : rules.dsti.shockPoints;
    return Math.min(rules.dsti.maxStressRate, base + increment);
  }

  function calculateDSTI(params) {
    const income = Math.max(0, n(params.acceptedIncome));
    const livingMinimum = calculateLivingMinimum(params.adults, params.children);
    const availableIncome = Math.max(0, income - livingMinimum);
    const maximumAllPayments = availableIncome * rules.dsti.maxShare;
    const existingPayments = Math.max(0, n(params.existingPayments));
    const revolvingPayment = Math.max(0, n(params.revolvingLimits)) * rules.dsti.revolvingDebtShare;
    const realPayment = Math.max(0, n(params.realPayment));
    const stressedPayment = Math.max(realPayment, n(params.stressedPayment));
    const otherObligations = existingPayments + revolvingPayment;
    const totalAssessedPayments = otherObligations + stressedPayment;
    const maximumNewPayment = Math.max(0, maximumAllPayments - otherObligations);
    const value = availableIncome > 0 ? totalAssessedPayments / availableIncome * 100 : Infinity;
    const minimumIncome = livingMinimum + totalAssessedPayments / rules.dsti.maxShare;
    return { livingMinimum, availableIncome, maximumAllPayments, maximumNewPayment, realPayment, stressedPayment, existingPayments, revolvingPayment, totalAssessedPayments, value, reserve: maximumAllPayments - totalAssessedPayments, minimumIncome, passes: totalAssessedPayments <= maximumAllPayments && income > 0 };
  }

  function calculateHousingCosts(housing, mortgagePayment, loanInsurance) {
    const h = housing || {};
    const operations = ['electricity', 'gas', 'heating', 'water', 'manager', 'repairFund', 'internet', 'parking', 'maintenance', 'other'].reduce((sum, key) => sum + Math.max(0, n(h[key])), 0) + Math.max(0, n(h.annualTax)) / 12;
    const insurance = Math.max(0, n(h.propertyInsurance)) + Math.max(0, n(loanInsurance));
    const reserves = Math.max(0, n(h.repairsReserve));
    const mortgage = Math.max(0, n(mortgagePayment));
    return { mortgage, operations, insurance, reserves, total: mortgage + operations + insurance + reserves };
  }

  function calculateHouseholdCashflow(params) {
    const income = Math.max(0, n(params.income));
    const outgoings = Math.max(0, n(params.existingPayments)) + Math.max(0, n(params.housingCosts)) + Math.max(0, n(params.householdCosts));
    const reserve = income - outgoings;
    const ratio = income > 0 ? reserve / income : -Infinity;
    const label = reserve < 0 ? 'Deficit' : ratio < cfg.reserveThresholds.critical ? 'Kriticky nízka' : ratio < cfg.reserveThresholds.borderline ? 'Hraničná' : ratio < cfg.reserveThresholds.good ? 'Dobrá' : 'Veľmi dobrá';
    return { income, outgoings, reserve, ratio, yearlyReserve: reserve * 12, savingsPotential: Math.max(0, reserve), label };
  }

  function calculateEmergencyFundCoverage(savings, monthlyOutgoings) {
    const expenses = Math.max(0, n(monthlyOutgoings));
    const amount = Math.max(0, n(savings));
    return { months: expenses > 0 ? amount / expenses : Infinity, targets: { three: expenses * 3, six: expenses * 6, twelve: expenses * 12 }, gapToSix: Math.max(0, expenses * 6 - amount) };
  }

  function calculateRequiredIncome(params) {
    const bankMinimum = Math.max(n(params.dtiMinimum), n(params.dstiMinimum));
    const mortgage = Math.max(0, n(params.mortgagePayment));
    const housing = Math.max(0, n(params.housingCosts));
    const household = Math.max(0, n(params.householdCosts));
    const existing = Math.max(0, n(params.existingPayments));
    const stressedHousing = housing - mortgage + Math.max(mortgage, n(params.stressedPayment));
    const recommended = Math.max(bankMinimum, mortgage / 0.3, housing / 0.4, (housing + household + existing) / 0.8);
    const comfortable = Math.max(recommended, housing / 0.33, (stressedHousing + household + existing) / 0.7);
    return { bankMinimum, recommended, comfortable };
  }

  function calculateExtraPaymentScenario(principal, annualRate, months, options) {
    const base = generateAmortizationSchedule(principal, annualRate, months);
    const extra = generateAmortizationSchedule(principal, annualRate, months, options);
    return { base, extra, monthsSaved: Math.max(0, base.months - extra.months), interestSaved: Math.max(0, base.totalInterest - extra.totalInterest), newMonths: extra.months };
  }

  function calculateRefixationScenario(principal, originalRate, totalMonths, changeMonth, newRate) {
    const base = generateAmortizationSchedule(principal, originalRate, totalMonths);
    const index = clamp(Math.floor(n(changeMonth)), 1, totalMonths) - 1;
    const balance = base.rows[index] ? base.rows[index].balance : 0;
    const remainingMonths = Math.max(1, totalMonths - index - 1);
    const newPayment = calculateMonthlyPayment(balance, newRate, remainingMonths);
    const interestBefore = base.rows[index] ? base.rows[index].cumulativeInterest : 0;
    const after = generateAmortizationSchedule(balance, newRate, remainingMonths);
    return { balance, remainingMonths, newPayment, difference: newPayment - base.monthlyPayment, newTotalInterest: interestBefore + after.totalInterest, newTotalPaid: principal + interestBefore + after.totalInterest };
  }

  function calculateFinancialScore(metrics) {
    const factors = [];
    const ltvScore = clamp(100 - Math.max(0, n(metrics.ltv) - 60) * 2.5, 0, 100);
    const dtiRatio = n(metrics.dtiLimit) > 0 ? n(metrics.dti) / n(metrics.dtiLimit) : 2;
    const dtiScore = clamp(115 - dtiRatio * 100, 0, 100);
    const dstiScore = clamp(120 - n(metrics.dsti) * 2, 0, 100);
    const housingScore = clamp(110 - n(metrics.housingShare) * 180, 0, 100);
    const reserveScore = clamp(n(metrics.reserveRatio) * 250, 0, 100);
    const emergencyScore = clamp(n(metrics.emergencyMonths) / 6 * 100, 0, 100);
    const stressScore = n(metrics.stressReserve) >= 0 ? clamp(60 + n(metrics.stressReserve) / Math.max(1, n(metrics.income)) * 200, 0, 100) : 10;
    const debtScore = n(metrics.existingDebt) <= 0 ? 100 : clamp(100 - n(metrics.existingDebt) / Math.max(1, n(metrics.income) * 12) * 20, 0, 100);
    const score = Math.round(ltvScore * .17 + dtiScore * .17 + dstiScore * .17 + housingScore * .14 + reserveScore * .14 + emergencyScore * .09 + stressScore * .08 + debtScore * .04);
    if (ltvScore >= 70) factors.push({ type: 'positive', text: 'Primeraná výška úveru voči hodnote nehnuteľnosti.' }); else factors.push({ type: 'negative', text: 'Vysoké LTV znižuje odolnosť financovania.' });
    if (reserveScore >= 55) factors.push({ type: 'positive', text: 'Mesačný rozpočet vytvára použiteľnú rezervu.' }); else factors.push({ type: 'negative', text: 'Mesačná rezerva je nízka; pomôže nižší úver alebo vyšší príjem.' });
    if (emergencyScore < 50) factors.push({ type: 'negative', text: 'Úspory nepokrývajú odporúčaných šesť mesiacov výdavkov.' });
    if (stressScore >= 60) factors.push({ type: 'positive', text: 'Rozpočet ostáva kladný aj po úrokovom strese.' }); else factors.push({ type: 'negative', text: 'Úrokový stres by rozpočet výrazne zaťažil.' });
    const label = score >= 85 ? 'Bezpečné' : score >= 70 ? 'Zvládnuteľné' : score >= 55 ? 'Hraničné' : score >= 35 ? 'Rizikové' : 'Pravdepodobne nevyhovujúce';
    const tone = score >= 70 ? 'safe' : score >= 55 ? 'warning' : 'danger';
    return { score, label, tone, factors };
  }

  function calculateOneTimeCosts(oneTime, ownContribution, availableCash) {
    const o = oneTime || {};
    const sideCosts = ['appraisal', 'cadastre', 'legal', 'notary', 'bankFees', 'broker', 'insurance', 'moving', 'furniture', 'renovation', 'equipment', 'other'].reduce((sum, key) => sum + Math.max(0, n(o[key])), 0);
    const contribution = Math.max(0, n(ownContribution));
    const needed = contribution + sideCosts + Math.max(0, n(o.savingsAfterPurchase));
    return { contribution, sideCosts, needed, cashAfterPurchase: n(availableCash) - contribution - sideCosts };
  }

  ns.Calculations = { n, clamp, calculateMonthlyPayment, generateAmortizationSchedule, summarizeAmortization, calculateLTV, calculateDTILimit, calculateDTI, calculateLivingMinimum, calculateStressInterestRate, calculateDSTI, calculateHousingCosts, calculateHouseholdCashflow, calculateEmergencyFundCoverage, calculateRequiredIncome, calculateExtraPaymentScenario, calculateRefixationScenario, calculateFinancialScore, calculateOneTimeCosts };
})(window);
