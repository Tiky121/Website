(function (global) {
  'use strict';
  const ns = global.Mortgage360 = global.Mortgage360 || {};
  const limits = ns.APP_CONFIG.validation;
  const num = (v) => Number(v);

  function validateState(state) {
    const errors = {};
    const price = num(state.property.price);
    const bankValue = num(state.property.bankValue);
    const own = num(state.financing.ownFunds);
    const loan = num(state.financing.requestedLoan);
    const rate = state.financing.customRateEnabled ? num(state.financing.customRate) : Math.max(0, num(state.financing.baseRate) - num(state.financing.productDiscount));
    const term = num(state.financing.termYears);
    if (!Number.isFinite(price) || price <= 0) errors['property.price'] = 'Zadajte kúpnu cenu vyššiu ako 0 €.';
    else if (price > limits.maxPropertyPrice) errors['property.price'] = 'Cena je mimo podporovaného rozsahu (max. 10 mil. €).';
    if (!Number.isFinite(bankValue) || bankValue <= 0) errors['property.bankValue'] = 'Zadajte bankou uznanú hodnotu vyššiu ako 0 €.';
    if (!Number.isFinite(own) || own < 0) errors['financing.ownFunds'] = 'Vlastné zdroje nemôžu byť záporné.';
    else if (Number.isFinite(price) && own > price) errors['financing.ownFunds'] = 'Vlastné zdroje na kúpnu cenu nemôžu prevýšiť kúpnu cenu.';
    if (!Number.isFinite(loan) || loan < 0) errors['financing.requestedLoan'] = 'Výška hypotéky nemôže byť záporná.';
    else if (loan > limits.maxMortgage) errors['financing.requestedLoan'] = 'Úver je mimo podporovaného rozsahu (max. 10 mil. €).';
    else if (bankValue > 0 && loan > bankValue) errors['financing.requestedLoan'] = 'Úver prevyšuje bankou uznanú hodnotu nehnuteľnosti.';
    if (!Number.isFinite(rate) || rate < 0 || rate > limits.maxRate) errors['financing.baseRate'] = 'Úrok musí byť v rozsahu 0 až 30 %.';
    if (!Number.isFinite(term) || term < limits.minTerm || term > limits.maxTerm) errors['financing.termYears'] = 'Splatnosť musí byť 5 až 30 rokov.';
    const totalIncome = (state.applicants || []).reduce((sum, a) => sum + Math.max(0, num(a.netIncome) || 0), 0);
    if (totalIncome <= 0) errors.applicants = 'Zadajte aspoň jeden kladný čistý príjem.';
    return { valid: Object.keys(errors).length === 0, errors };
  }

  function validateImportedState(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return 'Súbor neobsahuje platný objekt.';
    const required = ['property', 'financing', 'applicants', 'household', 'housing', 'oneTime'];
    const missing = required.filter((key) => !(key in data));
    if (missing.length) return `V importe chýbajú sekcie: ${missing.join(', ')}.`;
    if (!Array.isArray(data.applicants) || data.applicants.length < 1 || data.applicants.length > 2) return 'Import musí obsahovať jedného alebo dvoch žiadateľov.';
    return null;
  }

  ns.Validation = { validateState, validateImportedState };
})(window);
