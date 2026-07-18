(function (global) {
  'use strict';

  const NBS_RULES = Object.freeze({
    lastUpdated: '2026-07-01',
    ltv: {
      standard: { value: 80, validFrom: '2026-07-01', description: 'Štandardný horný limit pomeru úveru k hodnote zabezpečenia.', type: 'standard' },
      exception: { value: 90, validFrom: '2026-07-01', description: 'Horná hranica pásma možnej výnimky; schválenie nie je garantované.', type: 'exception' }
    },
    dti: {
      baseLimit: 8,
      validFrom: '2026-07-01',
      description: 'Násobok ročného čistého príjmu, upravený podľa veku a splatenia do 65 rokov.',
      type: 'standard',
      ageLimits: { 41: 7.75, 42: 7.5, 43: 7.25, 44: 7, 45: 6.75, 46: 6.5, 47: 6.25, 48: 6, 49: 5.75, 50: 5.5, 51: 5.25, 52: 5, 53: 4.75, 54: 4.5, 55: 4.25, 56: 4, 57: 3.75, 58: 3.5, 59: 3.25, 60: 3 }
    },
    dsti: {
      maxShare: 0.6,
      shockPoints: 2,
      longFixShockPoints: 1,
      maxStressRate: 6,
      longFixYears: 10,
      revolvingDebtShare: 0.03,
      revolvingDebtUnusedShare: 0.2,
      validFrom: '2026-07-01',
      description: 'Splátky môžu tvoriť najviac 60 % príjmu po odpočítaní životného minima.',
      type: 'standard'
    },
    livingMinimum: {
      validFrom: '2026-07-01', firstAdult: 295.22, additionalAdult: 205.96, dependentChild: 134.8,
      description: 'Mesačné sumy životného minima použité v orientačnom DSTI výpočte.', type: 'standard'
    }
  });

  const APP_CONFIG = Object.freeze({
    version: 1,
    locale: 'sk-SK',
    currency: 'EUR',
    validation: { maxPropertyPrice: 10000000, maxMortgage: 10000000, maxIncome: 1000000, maxRate: 30, minTerm: 5, maxTerm: 30, maxAge: 100 },
    reserveThresholds: { deficit: 0, critical: 0.1, borderline: 0.2, good: 0.3 },
    housingShareThresholds: { safe: 0.3, manageable: 0.4, borderline: 0.5 },
    emergencyFundMonths: { weak: 3, good: 6, excellent: 12 },
    estimatedHousingCosts: {
      apartment: { base: 85, perM2: 2.05 },
      house: { base: 125, perM2: 2.55 },
      newbuild: { base: 70, perM2: 1.7 },
      land: { base: 45, perM2: 0.85 }
    },
    defaults: {
      property: { type: 'apartment', price: 250000, bankValue: 250000, area: 72, location: 'Bratislava', ownedProperties: 0, firstHome: true },
      financing: { ownFunds: 50000, autoLoan: true, requestedLoan: 200000, baseRate: 3.89, productDiscount: 0, customRateEnabled: false, customRate: 3.89, termYears: 30, fixYears: 3, originationFee: 0, loanInsurance: 18, fullTermFixed: false, disableStress: false },
      applicants: [
        { age: 34, netIncome: 1900, otherIncome: 150, acceptedOtherPercent: 70, incomeType: 'employee' },
        { age: 32, netIncome: 1450, otherIncome: 0, acceptedOtherPercent: 50, incomeType: 'employee' }
      ],
      household: { adults: 2, children: 1, mode: 'simple', simpleCosts: 1150, food: 550, transport: 120, car: 180, school: 80, phones: 45, subscriptions: 25, insurance: 60, other: 90 },
      liabilities: [],
      revolving: { creditLimit: 0, overdraftLimit: 0, drawnAmount: 0 },
      housing: { electricity: 55, gas: 0, heating: 55, water: 30, manager: 45, repairFund: 65, internet: 25, parking: 0, propertyInsurance: 15, annualTax: 120, maintenance: 30, repairsReserve: 60, other: 10 },
      oneTime: { appraisal: 250, cadastre: 100, legal: 500, notary: 100, bankFees: 0, broker: 0, insurance: 120, moving: 800, furniture: 6000, renovation: 0, equipment: 1500, savingsAfterPurchase: 15000, other: 0 },
      refixation: { expectedRate: 4.5, changeYear: 3 },
      extra: { lumpSum: 0, monthlyExtra: 100, annualExtra: 0, startYear: 1, strategy: 'shorten' }
    }
  });

  global.Mortgage360 = global.Mortgage360 || {};
  global.Mortgage360.NBS_RULES = NBS_RULES;
  global.Mortgage360.APP_CONFIG = APP_CONFIG;
})(window);
