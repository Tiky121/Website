(function (global) {
  'use strict';
  const ns = global.Mortgage360;
  const C = ns.Calculations;
  const V = ns.Validation;
  const S = ns.Storage;
  const CFG = ns.APP_CONFIG;
  const RULES = ns.NBS_RULES;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const clone = S.clone;
  let state;
  let derived;
  let scenarios = S.loadScenarios();
  let amortizationView = 'yearly';
  let toastTimer;

  const householdFields = [
    ['food', 'Potraviny'], ['transport', 'Doprava'], ['car', 'Auto'], ['school', 'Škôlka alebo škola'], ['phones', 'Telefóny'], ['subscriptions', 'Predplatné'], ['insurance', 'Poistenia'], ['other', 'Ostatné výdavky']
  ];
  const housingFields = [
    ['electricity', 'Elektrina'], ['gas', 'Plyn'], ['heating', 'Kúrenie'], ['water', 'Voda'], ['manager', 'Správca'], ['repairFund', 'Fond opráv'], ['internet', 'Internet a televízia'], ['parking', 'Parkovanie'], ['propertyInsurance', 'Poistenie nehnuteľnosti'], ['annualTax', 'Daň z nehnuteľnosti za rok', true], ['maintenance', 'Pravidelná údržba'], ['repairsReserve', 'Rezerva na opravy'], ['other', 'Ostatné náklady']
  ];
  const oneTimeFields = [
    ['appraisal', 'Znalecký posudok'], ['cadastre', 'Kataster'], ['legal', 'Právne služby'], ['notary', 'Notár'], ['bankFees', 'Bankové poplatky'], ['broker', 'Sprostredkovateľ'], ['insurance', 'Poistenie'], ['moving', 'Sťahovanie'], ['furniture', 'Nábytok'], ['renovation', 'Rekonštrukcia'], ['equipment', 'Technické vybavenie'], ['savingsAfterPurchase', 'Finančná rezerva po kúpe'], ['other', 'Ostatné náklady']
  ];

  function deepMerge(base, incoming) {
    if (Array.isArray(base)) return Array.isArray(incoming) ? incoming : clone(base);
    const result = { ...base };
    if (!incoming || typeof incoming !== 'object') return result;
    Object.keys(incoming).forEach((key) => {
      if (base[key] && typeof base[key] === 'object' && !Array.isArray(base[key])) result[key] = deepMerge(base[key], incoming[key]);
      else result[key] = incoming[key];
    });
    return result;
  }
  function getPath(object, path) { return path.split('.').reduce((value, key) => value == null ? undefined : value[key], object); }
  function setPath(object, path, value) { const keys = path.split('.'); const last = keys.pop(); const target = keys.reduce((obj, key) => obj[key], object); target[last] = value; }
  function asNumber(v, fallback = 0) { const x = Number(v); return Number.isFinite(x) ? x : fallback; }
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]); }
  function formatEur(value, digits = 0) { if (!Number.isFinite(value)) return '—'; return new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value); }
  function formatPercent(value, digits = 1) { if (!Number.isFinite(value)) return '—'; return `${new Intl.NumberFormat('sk-SK', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value)} %`; }
  function formatNumber(value, digits = 2) { if (!Number.isFinite(value)) return '—'; return new Intl.NumberFormat('sk-SK', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value); }
  function formatDuration(months) { const m = Math.max(0, Math.round(months)); const y = Math.floor(m / 12); const rest = m % 12; return `${y} r. ${rest} mes.`; }
  function payoffDate(months) { const date = new Date(); date.setMonth(date.getMonth() + Math.max(0, Math.round(months))); return new Intl.DateTimeFormat('sk-SK', { month: 'short', year: 'numeric' }).format(date); }
  function formatDate(date) { return new Intl.DateTimeFormat('sk-SK', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${date}T00:00:00`)); }
  function text(id, value, animate = false) { const el = document.getElementById(id); if (!el) return; if (el.textContent !== String(value)) { el.textContent = value; if (animate) { el.classList.remove('animate-value'); void el.offsetWidth; el.classList.add('animate-value'); } } }
  function showToast(message) { const el = $('#toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600); }
  function download(name, content, type) { const blob = new Blob([content], { type }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }

  function fieldMarkup(path, label, value, annual) {
    return `<div class="field"><label>${esc(label)}</label><div class="input-affix"><input class="control state-input" data-path="${path}" type="number" min="0" step="${annual ? 10 : 1}" value="${asNumber(value)}"><span>€</span></div>${annual ? '<small class="field-hint">Ročná suma sa prepočíta na mesačný priemer.</small>' : ''}</div>`;
  }
  function renderGeneratedFields() {
    $('#household-detail-fields').innerHTML = householdFields.map(([key, label]) => fieldMarkup(`household.${key}`, label, state.household[key])).join('');
    $('#housing-cost-fields').innerHTML = housingFields.map(([key, label, annual]) => fieldMarkup(`housing.${key}`, label, state.housing[key], annual)).join('');
    $('#one-time-fields').innerHTML = oneTimeFields.map(([key, label]) => fieldMarkup(`oneTime.${key}`, label, state.oneTime[key])).join('');
  }
  function applicantMarkup(applicant, index) {
    const types = [['employee','Zamestnanec'],['selfEmployed','SZČO'],['owner','Konateľ alebo majiteľ firmy'],['parental','Rodičovská alebo materská'],['pension','Dôchodok'],['other','Iný príjem']];
    return `<article class="applicant-card"><div class="subsection-head"><h4>Žiadateľ ${index + 1}</h4>${index === 1 ? '<button class="button ghost danger small remove-applicant" type="button">Odstrániť</button>' : ''}</div><div class="input-grid">
      <div class="field"><label>Vek</label><div class="input-affix"><input class="control state-input" data-path="applicants.${index}.age" type="number" min="18" max="100" step="1" value="${asNumber(applicant.age)}"><span>rokov</span></div></div>
      <div class="field"><label>Typ príjmu</label><select class="control state-input" data-path="applicants.${index}.incomeType">${types.map(([v,l]) => `<option value="${v}" ${applicant.incomeType === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label>Mesačný čistý príjem</label><div class="input-affix"><input class="control state-input" data-path="applicants.${index}.netIncome" type="number" min="0" step="50" value="${asNumber(applicant.netIncome)}"><span>€</span></div></div>
      <div class="field"><label>Pravidelný ďalší príjem</label><div class="input-affix"><input class="control state-input" data-path="applicants.${index}.otherIncome" type="number" min="0" step="10" value="${asNumber(applicant.otherIncome)}"><span>€</span></div></div>
      <div class="field full"><label>Bankou akceptovaná časť ďalšieho príjmu</label><div class="range-pair"><input class="linked-range" data-target-path="applicants.${index}.acceptedOtherPercent" type="range" min="0" max="100" step="5" value="${asNumber(applicant.acceptedOtherPercent)}"><div class="input-affix"><input class="control state-input" data-path="applicants.${index}.acceptedOtherPercent" type="number" min="0" max="100" step="5" value="${asNumber(applicant.acceptedOtherPercent)}"><span>%</span></div></div></div>
      <div class="field full"><small class="field-hint" id="applicant-income-${index}">—</small></div>
    </div></article>`;
  }
  function renderApplicants() {
    $('#applicants-container').innerHTML = state.applicants.map(applicantMarkup).join('');
    $('#toggle-applicant').textContent = state.applicants.length < 2 ? 'Pridať žiadateľa' : 'Max. 2 žiadatelia';
    $('#toggle-applicant').disabled = state.applicants.length >= 2;
  }
  function liabilityMarkup(item, index) {
    const types = [['consumer','Spotrebný úver'],['leasing','Leasing'],['mortgage','Existujúca hypotéka'],['alimony','Výživné'],['other','Iný záväzok']];
    return `<article class="liability-card"><div class="subsection-head"><h4>Záväzok ${index + 1}</h4><button class="button ghost danger small remove-liability" data-index="${index}" type="button">Odstrániť</button></div><div class="input-grid">
      <div class="field"><label>Názov</label><input class="control state-input" data-path="liabilities.${index}.name" type="text" maxlength="80" value="${esc(item.name)}"></div>
      <div class="field"><label>Typ</label><select class="control state-input" data-path="liabilities.${index}.type">${types.map(([v,l]) => `<option value="${v}" ${item.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label>Zostávajúci dlh</label><div class="input-affix"><input class="control state-input" data-path="liabilities.${index}.remainingDebt" type="number" min="0" step="100" value="${asNumber(item.remainingDebt)}"><span>€</span></div></div>
      <div class="field"><label>Mesačná splátka</label><div class="input-affix"><input class="control state-input" data-path="liabilities.${index}.payment" type="number" min="0" step="10" value="${asNumber(item.payment)}"><span>€</span></div></div>
      <div class="field full"><label>Zostávajúca splatnosť</label><div class="input-affix"><input class="control state-input" data-path="liabilities.${index}.months" type="number" min="0" max="600" step="1" value="${asNumber(item.months)}"><span>mesiacov</span></div></div>
    </div></article>`;
  }
  function renderLiabilities() { const root = $('#liabilities-container'); root.innerHTML = state.liabilities.length ? state.liabilities.map(liabilityMarkup).join('') : '<div class="empty-state">Zatiaľ nemáte pridaný žiadny záväzok.</div>'; }

  function householdCosts() { return state.household.mode === 'simple' ? Math.max(0, asNumber(state.household.simpleCosts)) : householdFields.reduce((sum, [key]) => sum + Math.max(0, asNumber(state.household[key])), 0); }
  function acceptedApplicants() { return state.applicants.map((a) => ({ ...a, acceptedIncome: Math.max(0, asNumber(a.netIncome)) + Math.max(0, asNumber(a.otherIncome)) * Math.max(0, Math.min(100, asNumber(a.acceptedOtherPercent))) / 100 })); }
  function makeStressScenario(name, rate, incomeMultiplier = 1, energyMultiplier = 1) {
    const payment = C.calculateMonthlyPayment(derived.loan, rate, derived.months);
    const energyKeys = new Set(['electricity','gas','heating','water']);
    const altered = { ...state.housing };
    energyKeys.forEach((key) => { altered[key] = asNumber(altered[key]) * energyMultiplier; });
    const housing = C.calculateHousingCosts(altered, payment, state.financing.loanInsurance);
    const income = derived.netIncome * incomeMultiplier;
    const reserve = income - derived.existingPayments - derived.householdCosts - housing.total;
    const share = income > 0 ? housing.total / income : Infinity;
    const tone = reserve < 0 || share > .5 ? 'danger' : reserve < income * .1 || share > .4 ? 'warning' : 'safe';
    return { name, rate, payment, total: housing.total, reserve, share, tone };
  }
  function compute() {
    const price = Math.max(0, asNumber(state.property.price));
    if (state.financing.autoLoan) state.financing.requestedLoan = Math.max(0, price - Math.max(0, asNumber(state.financing.ownFunds)));
    const loan = Math.max(0, asNumber(state.financing.requestedLoan));
    const termYears = Math.max(5, Math.min(30, asNumber(state.financing.termYears, 30)));
    const months = Math.round(termYears * 12);
    const rate = state.financing.customRateEnabled ? Math.max(0, asNumber(state.financing.customRate)) : Math.max(0, asNumber(state.financing.baseRate) - asNumber(state.financing.productDiscount));
    const amort = C.generateAmortizationSchedule(loan, rate, months);
    const yearly = C.summarizeAmortization(amort.rows);
    const applicants = acceptedApplicants();
    const netIncome = applicants.reduce((sum, a) => sum + Math.max(0, asNumber(a.netIncome)) + Math.max(0, asNumber(a.otherIncome)), 0);
    const acceptedIncome = applicants.reduce((sum, a) => sum + a.acceptedIncome, 0);
    const existingDebt = state.liabilities.reduce((sum, item) => sum + Math.max(0, asNumber(item.remainingDebt)), 0);
    const existingPayments = state.liabilities.reduce((sum, item) => sum + Math.max(0, asNumber(item.payment)), 0);
    const revolvingLimits = Math.max(0, asNumber(state.revolving.creditLimit)) + Math.max(0, asNumber(state.revolving.overdraftLimit));
    const drawn = Math.min(revolvingLimits, Math.max(0, asNumber(state.revolving.drawnAmount)));
    const regulatoryRevolvingDebt = drawn + Math.max(0, revolvingLimits - drawn) * RULES.dsti.revolvingDebtUnusedShare;
    const totalDebt = loan + existingDebt + regulatoryRevolvingDebt;
    const ltv = C.calculateLTV(loan, state.property.bankValue);
    const dti = C.calculateDTI(applicants, termYears, totalDebt);
    const stressRate = C.calculateStressInterestRate(rate, state.financing.fixYears, state.financing.fullTermFixed, state.financing.disableStress);
    const stressPayment = C.calculateMonthlyPayment(loan, stressRate, months);
    const dsti = C.calculateDSTI({ acceptedIncome, adults: state.household.adults, children: state.household.children, existingPayments, revolvingLimits, realPayment: amort.monthlyPayment, stressedPayment: stressPayment });
    const housing = C.calculateHousingCosts(state.housing, amort.monthlyPayment, state.financing.loanInsurance);
    const hhCosts = householdCosts();
    const cashflow = C.calculateHouseholdCashflow({ income: netIncome, existingPayments, housingCosts: housing.total, householdCosts: hhCosts });
    const emergency = C.calculateEmergencyFundCoverage(state.oneTime.savingsAfterPurchase, cashflow.outgoings);
    const incomes = C.calculateRequiredIncome({ dtiMinimum: dti.minimumIncome, dstiMinimum: dsti.minimumIncome, mortgagePayment: amort.monthlyPayment, housingCosts: housing.total, householdCosts: hhCosts, existingPayments, stressedPayment: stressPayment });
    const oneTime = C.calculateOneTimeCosts(state.oneTime, Math.max(0, price - loan), Math.max(0, asNumber(state.financing.ownFunds)) + Math.max(0, asNumber(state.oneTime.savingsAfterPurchase)));
    const originationFee = Math.max(0, asNumber(state.financing.originationFee));
    oneTime.sideCosts += originationFee; oneTime.needed += originationFee; oneTime.cashAfterPurchase -= originationFee;
    const refixYear = Math.max(1, Math.min(termYears, asNumber(state.refixation.changeYear, state.financing.fixYears)));
    const refix = C.calculateRefixationScenario(loan, rate, months, refixYear * 12, Math.max(0, asNumber(state.refixation.expectedRate)));
    const extra = C.calculateExtraPaymentScenario(loan, rate, months, state.extra);
    const housingShare = netIncome > 0 ? housing.total / netIncome : Infinity;
    const stressReserve = netIncome - existingPayments - hhCosts - (housing.total - amort.monthlyPayment + stressPayment);
    const score = C.calculateFinancialScore({ ltv: ltv.value, dti: dti.value, dtiLimit: dti.weightedLimit, dsti: dsti.value, housingShare, reserveRatio: cashflow.ratio, emergencyMonths: emergency.months, stressReserve, income: netIncome, existingDebt });
    const stressScenarios = [
      makeStressScenario.bind(null, 'Úrok +1 p. b.', Math.min(rate + 1, 30), 1, 1),
      makeStressScenario.bind(null, 'Úrok +2 p. b.', Math.min(rate + 2, 30), 1, 1),
      makeStressScenario.bind(null, 'Úrok 6 %', 6, 1, 1),
      makeStressScenario.bind(null, 'Príjem −10 %', rate, .9, 1),
      makeStressScenario.bind(null, 'Príjem −20 %', rate, .8, 1),
      makeStressScenario.bind(null, 'Energie +20 %', rate, 1, 1.2),
      makeStressScenario.bind(null, 'Energie +40 %', rate, 1, 1.4),
      makeStressScenario.bind(null, 'Kombinovaný nepriaznivý', Math.min(rate + 2, 30), .8, 1.4)
    ];
    const result = { price, loan, rate, termYears, months, amort, yearly, applicants, netIncome, acceptedIncome, existingDebt, existingPayments, revolvingLimits, totalDebt, ltv, dti, stressRate, stressPayment, dsti, housing, householdCosts: hhCosts, cashflow, emergency, incomes, oneTime, refixYear, refix, extra, housingShare, stressReserve, score };
    result.requiredOwn80 = Math.max(0, price - Math.max(0, asNumber(state.property.bankValue)) * RULES.ltv.standard.value / 100);
    result.requiredOwn90 = Math.max(0, price - Math.max(0, asNumber(state.property.bankValue)) * RULES.ltv.exception.value / 100);
    derived = result;
    result.stressScenarios = stressScenarios.map((factory) => factory());
    return result;
  }

  function toneBadge(el, tone, label) { el.className = `badge ${tone}`; el.innerHTML = `<span class="status-dot"></span>${esc(label)}`; }
  function metricTone(element, tone) { element.classList.remove('safe','warning','danger'); if (tone) element.classList.add(tone); }
  function renderValidation() {
    const result = V.validateState(state);
    $$('[data-error-for]').forEach((el) => { const path = el.dataset.errorFor; el.textContent = result.errors[path] || ''; const input = $(`[data-path="${path}"]`); if (input) input.setAttribute('aria-invalid', result.errors[path] ? 'true' : 'false'); });
    const applicantsError = result.errors.applicants; $('#applicants-container').setAttribute('aria-invalid', applicantsError ? 'true' : 'false');
    return result;
  }
  function renderRegulatory(d) {
    text('ltv-value', formatPercent(d.ltv.value, 1));
    const ltvTone = d.ltv.status === 'safe' ? 'safe' : d.ltv.status === 'exception' ? 'warning' : 'danger';
    toneBadge($('#ltv-status'), ltvTone, d.ltv.status === 'safe' ? 'Vyhovuje' : d.ltv.status === 'exception' ? 'Pásmo výnimky' : 'Nevyhovuje');
    $('#ltv-meter').className = `meter ${ltvTone}`; $('#ltv-meter').style.setProperty('--value', `${Math.min(100, d.ltv.value / 90 * 100)}%`);
    const missing80 = Math.max(0, d.requiredOwn80 - Math.max(0, d.price - d.loan));
    $('#ltv-details').innerHTML = `<div class="result-line tiny"><span>Vklad pri 80 % LTV</span><strong>${formatEur(d.requiredOwn80)}</strong></div><div class="result-line tiny"><span>Vklad pri 90 % LTV</span><strong>${formatEur(d.requiredOwn90)}</strong></div><div class="result-line tiny"><span>Rozdiel</span><strong>${formatEur(d.requiredOwn80 - d.requiredOwn90)}</strong></div><div class="result-line tiny"><span>Chýba do 80 %</span><strong>${formatEur(missing80)}</strong></div><small class="field-hint">Potrebný vklad zahŕňa aj rozdiel medzi kúpnou cenou a bankovou hodnotou.</small>`;
    text('dti-value', Number.isFinite(d.dti.value) ? `${formatNumber(d.dti.value, 2)}×` : '—');
    const dtiTone = d.dti.passes ? 'safe' : 'danger'; toneBadge($('#dti-status'), dtiTone, d.dti.passes ? 'Vyhovuje' : 'Nad limitom');
    $('#dti-meter').className = `meter ${dtiTone}`; $('#dti-meter').style.setProperty('--value', `${Math.min(100, d.dti.value / Math.max(.01, d.dti.weightedLimit) * 100)}%`);
    $('#dti-details').innerHTML = `<div class="result-line tiny"><span>Vážený limit</span><strong>${formatNumber(d.dti.weightedLimit, 2)}×</strong></div><div class="result-line tiny"><span>Maximálny dlh</span><strong>${formatEur(d.dti.maxDebt)}</strong></div><div class="result-line tiny"><span>Zostávajúca kapacita</span><strong>${formatEur(d.dti.remainingCapacity)}</strong></div><div class="result-line tiny"><span>Prekročenie limitu</span><strong>${formatEur(d.dti.exceedsBy)}</strong></div><div class="result-line tiny"><span>Minimum príjmu</span><strong>${formatEur(d.dti.minimumIncome)}/mes.</strong></div>${d.dti.details.map((x,i)=>`<small class="field-hint">Žiadateľ ${i+1}: limit ${formatNumber(x.limit,2)}×, kapacita ${formatEur(x.capacity)}</small>`).join('<br>')}`;
    text('dsti-value', formatPercent(d.dsti.value, 1));
    const dstiTone = d.dsti.passes ? 'safe' : 'danger'; toneBadge($('#dsti-status'), dstiTone, d.dsti.passes ? 'Vyhovuje' : 'Nad limitom');
    $('#dsti-meter').className = `meter ${dstiTone}`; $('#dsti-meter').style.setProperty('--value', `${Math.min(100, d.dsti.value / 60 * 100)}%`);
    $('#dsti-details').innerHTML = `<div class="result-line tiny"><span>Reálna splátka</span><strong>${formatEur(d.dsti.realPayment)}</strong></div><div class="result-line tiny"><span>Stresová splátka (${formatPercent(d.stressRate, 2)})</span><strong>${formatEur(d.dsti.stressedPayment)}</strong></div><div class="result-line tiny"><span>Max. nová splátka</span><strong>${formatEur(d.dsti.maximumNewPayment)}</strong></div><div class="result-line tiny"><span>Rezerva do limitu</span><strong>${formatEur(d.dsti.reserve)}</strong></div><div class="result-line tiny"><span>Životné minimum</span><strong>${formatEur(d.dsti.livingMinimum, 2)}</strong></div><div class="result-line tiny"><span>Minimum príjmu</span><strong>${formatEur(d.dsti.minimumIncome)}/mes.</strong></div>`;
    const warning = $('#regulatory-warning');
    if (d.ltv.status === 'exception') { warning.classList.remove('hide'); warning.textContent = 'Úver sa nachádza v pásme výnimky. Poskytnutie takejto hypotéky nie je garantované a závisí od rozhodnutia banky.'; }
    else if (!d.dti.passes || !d.dsti.passes || d.ltv.status === 'fail') { warning.classList.remove('hide'); warning.textContent = 'Aspoň jeden orientačný regulačný limit nie je splnený. Špecifické výnimky a uznanie príjmov vie záväzne posúdiť iba banka.'; }
    else warning.classList.add('hide');
    toneBadge($('#reg-overall'), d.ltv.status !== 'fail' && d.dti.passes && d.dsti.passes ? (d.ltv.status === 'exception' ? 'warning' : 'safe') : 'danger', d.ltv.status !== 'fail' && d.dti.passes && d.dsti.passes ? 'Limity orientačne splnené' : 'Vyžaduje pozornosť');
  }
  function renderSummary(d) {
    text('sum-payment', formatEur(d.amort.monthlyPayment), true); text('sum-payment-sub', `${formatPercent(d.rate, 2)} na ${d.termYears} rokov`);
    text('sum-housing', formatEur(d.housing.total), true); text('sum-housing-sub', `${formatPercent(d.housingShare * 100, 1)} čistého príjmu`);
    text('sum-capital', formatEur(d.oneTime.contribution + d.oneTime.sideCosts), true); text('sum-capital-sub', `${formatEur(d.oneTime.contribution)} vklad + ${formatEur(d.oneTime.sideCosts)} náklady`);
    text('sum-income', formatEur(d.incomes.recommended), true); text('sum-overpayment', formatEur(d.amort.totalInterest), true); text('sum-overpayment-sub', `${formatPercent(d.loan > 0 ? d.amort.totalInterest / d.loan * 100 : 0, 1)} z istiny`);
    text('sum-rating', d.score.label, true); text('sum-score', `Interné skóre ${d.score.score}/100`);
  }
  function renderBudget(d) {
    text('income-total', formatEur(d.netIncome)); text('accepted-income', `${formatEur(d.acceptedIncome)} bankou uvažované`); text('housing-total', formatEur(d.housing.total)); text('housing-share', `${formatPercent(d.housingShare * 100)} z príjmu`); text('cashflow-reserve', formatEur(d.cashflow.reserve)); text('cashflow-reserve-sub', `${formatEur(d.cashflow.yearlyReserve)} ročne`); text('savings-value', formatEur(asNumber(state.oneTime.savingsAfterPurchase))); text('savings-months', `${formatNumber(d.emergency.months, 1)} mesiacov výdavkov`); text('income-bank-min', formatEur(d.incomes.bankMinimum)); text('income-comfort', formatEur(d.incomes.comfortable));
    text('budget-mortgage', formatEur(d.housing.mortgage)); text('budget-operations', formatEur(d.housing.operations)); text('budget-insurance', formatEur(d.housing.insurance)); text('budget-repairs', formatEur(d.housing.reserves)); text('budget-other', formatEur(d.existingPayments + d.householdCosts)); text('reserve-target-3', formatEur(d.emergency.targets.three)); text('reserve-target-6', formatEur(d.emergency.targets.six)); text('reserve-target-12', formatEur(d.emergency.targets.twelve)); text('reserve-gap-6', formatEur(d.emergency.gapToSix));
    const tone = d.cashflow.reserve < 0 ? 'danger' : d.cashflow.ratio < .2 ? 'warning' : 'safe'; toneBadge($('#cashflow-status'), tone, `${d.cashflow.label} rezerva · ${formatPercent(d.cashflow.ratio * 100)}`);
    metricTone($('#cashflow-reserve').closest('.metric'), tone); metricTone($('#housing-total').closest('.metric'), d.housingShare > .5 ? 'danger' : d.housingShare > .4 ? 'warning' : 'safe');
  }
  function renderScore(d) { $('#score-ring').style.setProperty('--score', d.score.score); text('score-number', d.score.score); text('score-label', d.score.label); $('#score-factors').innerHTML = d.score.factors.map((f) => `<li class="${f.type === 'negative' ? 'negative' : ''}">${esc(f.text)}</li>`).join(''); }
  function renderLoanDetails(d) {
    const first = d.amort.rows[0] || { scheduledPrincipal: 0, interest: 0 }; text('loan-annual', formatEur(d.amort.monthlyPayment * 12)); text('loan-total-paid', formatEur(d.amort.totalPaid)); text('loan-interest-share', `z toho ${formatEur(d.amort.totalInterest)} úroky`); text('loan-payoff', payoffDate(d.amort.months)); text('loan-first-principal', formatEur(first.scheduledPrincipal, 2)); text('loan-first-interest', `${formatEur(first.interest, 2)} úrok`); text('loan-final-payment', formatEur(d.amort.finalPayment, 2)); text('cash-needed', formatEur(d.oneTime.needed)); text('cash-contribution', formatEur(d.oneTime.contribution)); text('cash-side-costs', formatEur(d.oneTime.sideCosts)); text('cash-left', formatEur(asNumber(state.oneTime.savingsAfterPurchase)));
  }
  function renderStress(d) {
    $('#stress-scenarios').innerHTML = d.stressScenarios.map((s) => `<article class="stress-card"><span class="badge ${s.tone}"><span class="status-dot"></span>${s.tone === 'safe' ? 'Bezpečné' : s.tone === 'warning' ? 'Hraničné' : 'Rizikové'}</span><h4>${esc(s.name)}</h4><strong>${formatEur(s.payment)}/mes.</strong><div class="result-line tiny"><span>Bývanie</span><b>${formatEur(s.total)}</b></div><div class="result-line tiny"><span>Rezerva</span><b>${formatEur(s.reserve)}</b></div><div class="result-line tiny"><span>Podiel</span><b>${formatPercent(s.share * 100)}</b></div></article>`).join('');
  }
  function renderOptimization(d) { text('refix-balance', formatEur(d.refix.balance)); text('refix-year-label', `po ${d.refixYear}. roku`); text('refix-payment', formatEur(d.refix.newPayment)); text('refix-difference', `${d.refix.difference >= 0 ? '+' : '−'} ${formatEur(Math.abs(d.refix.difference))} mesačne`); text('refix-interest', formatEur(d.refix.newTotalInterest)); text('extra-time', formatDuration(d.extra.monthsSaved)); text('extra-interest', formatEur(d.extra.interestSaved)); text('extra-payoff', payoffDate(d.extra.newMonths)); }
  function renderRecommendations(d) {
    const recs = [];
    const currentContribution = Math.max(0, d.price - d.loan); const missing80 = Math.max(0, d.requiredOwn80 - currentContribution);
    if (missing80 > 0) recs.push(`Na štandardné 80 % LTV vám chýba ${formatEur(missing80)} vlastných zdrojov.`); else recs.push('Váš vlastný vklad dosahuje štandardné pásmo 80 % LTV.');
    recs.push(d.stressReserve >= 0 ? `Domácnosť by pri stresovej sadzbe ${formatPercent(d.stressRate, 2)} zostala v pluse ${formatEur(d.stressReserve)} mesačne.` : `Pri stresovej sadzbe ${formatPercent(d.stressRate, 2)} by mesačný rozpočet klesol do deficitu ${formatEur(Math.abs(d.stressReserve))}.`);
    recs.push(`Celkové náklady na bývanie tvoria ${formatPercent(d.housingShare * 100)} príjmu domácnosti${d.housingShare > .5 ? ', čo je rizikové.' : d.housingShare > .4 ? ', čo je hraničné.' : ', čo je v rozumnom pásme.'}`);
    const plus = Math.min(15000, d.loan); const lowerPayment = C.calculateMonthlyPayment(Math.max(0, d.loan - plus), d.rate, d.months); if (plus > 0) recs.push(`Zvýšením vlastného vkladu o ${formatEur(plus)} by splátka klesla približne o ${formatEur(d.amort.monthlyPayment - lowerPayment)} mesačne.`);
    if (asNumber(state.extra.monthlyExtra) > 0 || asNumber(state.extra.lumpSum) > 0 || asNumber(state.extra.annualExtra) > 0) recs.push(`Zadané mimoriadne splátky môžu ušetriť približne ${formatDuration(d.extra.monthsSaved)} a ${formatEur(d.extra.interestSaved)} na úrokoch.`);
    if (d.emergency.months < 6) recs.push(`Do šesťmesačnej finančnej rezervy chýba približne ${formatEur(d.emergency.gapToSix)}.`);
    $('#recommendations').innerHTML = recs.map((r) => `<div class="recommendation">${esc(r)}</div>`).join('');
  }
  function renderValuation(d) { text('price-per-m2', state.property.area > 0 ? formatEur(d.price / state.property.area) : '—'); const note = $('#valuation-note'); const diff = d.price - asNumber(state.property.bankValue); note.textContent = diff > 0 ? `Banka počíta LTV z uznanej hodnoty ${formatEur(state.property.bankValue)}, nie z vyššej kúpnej ceny. Rozdiel ${formatEur(diff)} musíte spravidla pokryť vlastnými zdrojmi navyše.` : 'LTV počítame z bankou uznanej hodnoty nehnuteľnosti. Ak banka uzná menej než je kúpna cena, potrebný vlastný vklad sa zvýši.'; }
  function renderApplicantsSummary(d) { d.applicants.forEach((a, i) => text(`applicant-income-${i}`, `Celkový príjem: ${formatEur(asNumber(a.netIncome) + asNumber(a.otherIncome))} · bankou uvažovaný: ${formatEur(a.acceptedIncome)} · DTI limit: ${formatNumber(C.calculateDTILimit(a.age, d.termYears), 2)}×`)); }
  function renderAmortization(d) {
    const query = Math.max(0, asNumber($('#year-search').value)); const rows = amortizationView === 'yearly' ? d.yearly : d.extra.extra.rows;
    const filtered = query ? rows.filter((r) => r.year === query) : rows;
    $('#amortization-body').innerHTML = filtered.map((r) => `<tr><td>${amortizationView === 'yearly' ? `${r.year}. rok` : `${r.month}. splátka / ${r.year}. rok`}</td><td>${formatEur(r.payment)}</td><td>${formatEur(r.principal)}</td><td>${formatEur(r.interest)}</td><td>${formatEur(r.extra)}</td><td>${formatEur(r.balance)}</td></tr>`).join('') || '<tr><td colspan="6">Pre zadaný rok sa nenašli údaje.</td></tr>';
  }
  function renderCharts(d) {
    const labels = d.yearly.map((r) => `${r.year}. r.`); const extraYears = C.summarizeAmortization(d.extra.extra.rows);
    ns.Charts.render('balance-chart', 'line', { labels, series: [{ name: 'Zostatok', data: d.yearly.map(r => r.balance) }] });
    ns.Charts.render('principal-chart', 'donut', { labels: ['Istina','Úroky'], values: [d.loan, d.amort.totalInterest] });
    ns.Charts.render('cost-chart', 'donut', { labels: ['Hypotéka','Prevádzka','Poistenia','Rezerva'], values: [d.housing.mortgage,d.housing.operations,d.housing.insurance,d.housing.reserves] });
    ns.Charts.render('payment-chart', 'line', { labels, series: [{ name: 'Istina', data: d.yearly.map(r => r.principal) }, { name: 'Úrok', data: d.yearly.map(r => r.interest) }] });
    ns.Charts.render('stress-chart', 'bar', { labels: ['Základ','Stres'], values: [d.amort.monthlyPayment,d.stressPayment] });
    ns.Charts.render('extra-chart', 'line', { labels, series: [{ name: 'Bez extra', data: d.yearly.map(r => r.balance) }, { name: 'S extra', data: labels.map((_,i) => extraYears[i] ? extraYears[i].balance : 0) }] });
    text('balance-chart-alt', `Zostatok klesne z ${formatEur(d.loan)} na 0 € za ${d.termYears} rokov.`); text('principal-chart-alt', `Istina ${formatEur(d.loan)}, úroky ${formatEur(d.amort.totalInterest)}.`); text('cost-chart-alt', `Mesačné bývanie spolu ${formatEur(d.housing.total)}.`); text('payment-chart-alt', 'V prvých rokoch tvorí úrok väčšiu časť splátky, neskôr rastie podiel istiny.'); text('stress-chart-alt', `Základná splátka ${formatEur(d.amort.monthlyPayment)}, stresová ${formatEur(d.stressPayment)}.`); text('extra-chart-alt', `Mimoriadne splátky ušetria ${formatDuration(d.extra.monthsSaved)}.`);
  }
  function currentScenario(name) { return { id: `${Date.now()}-${Math.random().toString(36).slice(2,8)}`, name, createdAt: new Date().toISOString(), state: clone(state), metrics: { price: derived.price, loan: derived.loan, ltv: derived.ltv.value, rate: derived.rate, termYears: derived.termYears, payment: derived.amort.monthlyPayment, housing: derived.housing.total, income: derived.incomes.recommended, interest: derived.amort.totalInterest, reserve: derived.cashflow.reserve, score: derived.score.score, rating: derived.score.label } }; }
  function renderScenarios() {
    text('scenario-count', `${scenarios.length} ${scenarios.length === 1 ? 'uložený' : scenarios.length >= 2 && scenarios.length <= 4 ? 'uložené' : 'uložených'}`);
    const root = $('#scenario-table-wrap'); if (!scenarios.length) { root.className = 'empty-state'; root.textContent = 'Uložte prvý scenár a porovnajte alternatívy.'; return; }
    root.className = 'table-wrap'; const metrics = [['Cena','price','eur','low'],['Hypotéka','loan','eur','low'],['LTV','ltv','percent','low'],['Úrok','rate','percent','low'],['Splatnosť','termYears','years','low'],['Mesačná splátka','payment','eur','low'],['Bývanie celkom','housing','eur','low'],['Potrebný príjem','income','eur','low'],['Zaplatené úroky','interest','eur','low'],['Mesačná rezerva','reserve','eur','high'],['Finančné skóre','score','score','high'],['Hodnotenie','rating','text','none']];
    const best = {}; metrics.forEach(([,key,,direction]) => { if (direction === 'none') return; const values = scenarios.map(s => s.metrics[key]).filter(Number.isFinite); best[key] = direction === 'low' ? Math.min(...values) : Math.max(...values); });
    const fmt = (v,t) => t === 'eur' ? formatEur(v) : t === 'percent' ? formatPercent(v,2) : t === 'years' ? `${v} r.` : t === 'score' ? `${v}/100` : esc(v);
    root.innerHTML = `<table><thead><tr><th>Ukazovateľ</th>${scenarios.map(s => `<th>${esc(s.name)}<div><button class="button ghost small load-scenario" data-id="${s.id}" type="button">Načítať</button> <button class="button ghost danger small delete-scenario" data-id="${s.id}" type="button">×</button></div></th>`).join('')}</tr></thead><tbody>${metrics.map(([label,key,type,direction]) => `<tr><td>${label}</td>${scenarios.map(s => `<td class="${direction !== 'none' && s.metrics[key] === best[key] ? 'best' : ''}">${fmt(s.metrics[key],type)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
  function syncControls() {
    $$('.state-input').forEach((input) => { const value = getPath(state, input.dataset.path); if (input.type === 'checkbox') input.checked = Boolean(value); else if (document.activeElement !== input) input.value = value == null ? '' : value; });
    $$('.linked-range').forEach((range) => { const value = getPath(state, range.dataset.targetPath); if (document.activeElement !== range) range.value = value == null ? 0 : value; });
    const loanInput = $('[data-path="financing.requestedLoan"]'); loanInput.disabled = Boolean(state.financing.autoLoan);
    $$('.custom-rate-field').forEach(el => el.classList.toggle('hide', !state.financing.customRateEnabled)); $$('.disable-stress-field').forEach(el => el.classList.toggle('hide', !state.financing.fullTermFixed));
    $('.simple-cost-field').classList.toggle('hide', state.household.mode !== 'simple'); $('.detail-cost-fields').classList.toggle('hide', state.household.mode === 'simple');
    $$('#household-mode button').forEach(btn => btn.classList.toggle('active', btn.dataset.mode === state.household.mode)); $$('#extra-strategy button').forEach(btn => btn.classList.toggle('active', btn.dataset.strategy === state.extra.strategy)); $$('#amortization-mode button').forEach(btn => btn.classList.toggle('active', btn.dataset.view === amortizationView));
  }
  function renderAll(save = true) {
    syncControls(); const d = compute(); syncControls(); renderValidation(); renderSummary(d); renderValuation(d); renderApplicantsSummary(d); renderRegulatory(d); renderBudget(d); renderScore(d); renderLoanDetails(d); renderStress(d); renderOptimization(d); renderRecommendations(d); renderAmortization(d); renderScenarios(); renderCharts(d); if (save) S.saveState(state);
  }
  function refreshStructure(save = true) { renderGeneratedFields(); renderApplicants(); renderLiabilities(); renderAll(save); }

  function handleStateInput(event) {
    const input = event.target.closest('.state-input'); if (!input) return;
    let value = input.type === 'checkbox' ? input.checked : input.type === 'number' || input.tagName === 'SELECT' && input.querySelector('option[value="0"]') ? asNumber(input.value) : input.value;
    if (input.tagName === 'SELECT' && ['financing.fixYears'].includes(input.dataset.path)) value = asNumber(input.value);
    setPath(state, input.dataset.path, value); renderAll();
  }
  function handleRange(event) { const range = event.target.closest('.linked-range'); if (!range) return; setPath(state, range.dataset.targetPath, asNumber(range.value)); renderAll(); }
  function bindEvents() {
    document.addEventListener('input', (e) => { if (e.target.matches('.state-input')) handleStateInput(e); else if (e.target.matches('.linked-range')) handleRange(e); });
    document.addEventListener('change', (e) => { if (e.target.matches('select.state-input, input[type="checkbox"].state-input')) handleStateInput(e); });
    $$('.accordion-header').forEach((button) => button.addEventListener('click', () => { const section = button.closest('.accordion'); const open = section.classList.toggle('open'); button.setAttribute('aria-expanded', String(open)); if (open) requestAnimationFrame(() => renderCharts(derived)); }));
    $('#toggle-applicant').addEventListener('click', () => { if (state.applicants.length < 2) { state.applicants.push({ age: 30, netIncome: 0, otherIncome: 0, acceptedOtherPercent: 50, incomeType: 'employee' }); renderApplicants(); renderAll(); } });
    document.addEventListener('click', (e) => { if (e.target.closest('.remove-applicant')) { state.applicants.splice(1,1); renderApplicants(); renderAll(); } const remove = e.target.closest('.remove-liability'); if (remove) { state.liabilities.splice(asNumber(remove.dataset.index),1); renderLiabilities(); renderAll(); } const load = e.target.closest('.load-scenario'); if (load) { const scenario = scenarios.find(s => s.id === load.dataset.id); if (scenario) { state = deepMerge(CFG.defaults, scenario.state); refreshStructure(); showToast(`Scenár „${scenario.name}“ bol načítaný.`); } } const del = e.target.closest('.delete-scenario'); if (del) { scenarios = scenarios.filter(s => s.id !== del.dataset.id); S.saveScenarios(scenarios); renderScenarios(); showToast('Scenár bol odstránený.'); } });
    $('#add-liability').addEventListener('click', () => { state.liabilities.push({ name: 'Nový záväzok', type: 'consumer', remainingDebt: 0, payment: 0, months: 0 }); renderLiabilities(); renderAll(); });
    $('#household-mode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { state.household.mode = b.dataset.mode; renderAll(); } });
    $('#extra-strategy').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { state.extra.strategy = b.dataset.strategy; renderAll(); } });
    $('#amortization-mode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { amortizationView = b.dataset.view; syncControls(); renderAmortization(derived); } });
    $('#year-search').addEventListener('input', () => renderAmortization(derived));
    $('#toggle-amortization').addEventListener('click', () => { const content = $('#amortization-content'); const hidden = content.classList.toggle('hide'); $('#toggle-amortization').textContent = hidden ? 'Rozbaliť' : 'Zbaliť'; });
    $('#estimate-housing').addEventListener('click', () => { const estimate = CFG.estimatedHousingCosts[state.property.type] || CFG.estimatedHousingCosts.apartment; const total = estimate.base + estimate.perM2 * Math.max(0, asNumber(state.property.area)); const shares = { electricity:.16, gas:.05, heating:.2, water:.1, manager:.12, repairFund:.14, internet:.07, parking:.03, propertyInsurance:.03, annualTax:.02, maintenance:.03, repairsReserve:.04, other:.01 }; Object.keys(shares).forEach(key => { state.housing[key] = Math.round(total * shares[key] * (key === 'annualTax' ? 12 : 1)); }); renderGeneratedFields(); renderAll(); showToast('Orientačný odhad nákladov bol doplnený.'); });
    $('#theme-toggle').addEventListener('click', () => { const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = next; S.saveTheme(next); $('#theme-toggle').setAttribute('aria-label', next === 'dark' ? 'Prepnúť svetlý režim' : 'Prepnúť tmavý režim'); requestAnimationFrame(() => renderCharts(derived)); });
    $('#new-calculation').addEventListener('click', () => { state = clone(CFG.defaults); refreshStructure(); showToast('Začali ste nový výpočet s demo údajmi.'); global.scrollTo({ top: 0, behavior: 'smooth' }); });
    $('#clear-demo').addEventListener('click', () => { state = clone(CFG.defaults); state.property.price = 0; state.property.bankValue = 0; state.property.area = 0; state.property.location = ''; state.financing.ownFunds = 0; state.financing.requestedLoan = 0; state.applicants = [{ age: 30, netIncome: 0, otherIncome: 0, acceptedOtherPercent: 50, incomeType: 'employee' }]; state.household.simpleCosts = 0; Object.keys(state.housing).forEach(k => state.housing[k] = 0); Object.keys(state.oneTime).forEach(k => state.oneTime[k] = 0); refreshStructure(); showToast('Demo údaje boli vymazané.'); });
    $('#save-scenario').addEventListener('click', () => { $('#scenario-name').value = `Scenár ${scenarios.length + 1}`; $('#save-dialog').showModal(); setTimeout(() => $('#scenario-name').select(), 0); });
    $('#confirm-save').addEventListener('click', (e) => { e.preventDefault(); const name = $('#scenario-name').value.trim(); if (!name) { $('#scenario-name').focus(); return; } scenarios.push(currentScenario(name)); S.saveScenarios(scenarios); $('#save-dialog').close(); renderScenarios(); showToast(`Scenár „${name}“ bol uložený.`); });
    $('#export-json').addEventListener('click', () => download(`hypoteka-360-${new Date().toISOString().slice(0,10)}.json`, JSON.stringify(state, null, 2), 'application/json;charset=utf-8'));
    $('#import-json').addEventListener('change', async (e) => { const file = e.target.files[0]; if (!file) return; try { const imported = JSON.parse(await file.text()); const error = V.validateImportedState(imported); if (error) throw new Error(error); state = deepMerge(CFG.defaults, imported); refreshStructure(); showToast('Výpočet bol úspešne importovaný.'); } catch (error) { showToast(`Import zlyhal: ${error.message}`); } finally { e.target.value = ''; } });
    $('#export-csv').addEventListener('click', () => { const head = ['Číslo splátky','Rok','Mesačná splátka','Istina','Úrok','Mimoriadna splátka','Zostatok']; const lines = derived.extra.extra.rows.map(r => [r.month,r.year,r.payment.toFixed(2),r.principal.toFixed(2),r.interest.toFixed(2),r.extra.toFixed(2),r.balance.toFixed(2)].join(';')); download('hypoteka-360-amortizacia.csv', `\ufeff${head.join(';')}\n${lines.join('\n')}`, 'text/csv;charset=utf-8'); });
    $('#print-report').addEventListener('click', () => global.print());
    $('#share-link').addEventListener('click', async () => { const url = new URL(global.location.href); url.search = ''; [['price',state.property.price],['value',state.property.bankValue],['own',state.financing.ownFunds],['rate',derived.rate],['term',derived.termYears]].forEach(([k,v]) => url.searchParams.set(k,v)); try { await navigator.clipboard.writeText(url.href); showToast('Odkaz so základnými údajmi bol skopírovaný.'); } catch (_) { const area = document.createElement('textarea'); area.value = url.href; document.body.appendChild(area); area.select(); document.execCommand('copy'); area.remove(); showToast('Odkaz bol skopírovaný.'); } });
    let resizeTimer; global.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => derived && renderCharts(derived), 120); });
  }
  function loadQuery(inputState) { const q = new URLSearchParams(global.location.search); const map = { price:'property.price', value:'property.bankValue', own:'financing.ownFunds', rate:'financing.baseRate', term:'financing.termYears' }; Object.entries(map).forEach(([param,path]) => { if (q.has(param) && Number.isFinite(Number(q.get(param)))) setPath(inputState,path,Number(q.get(param))); }); return inputState; }
  function init() {
    document.documentElement.dataset.theme = S.loadTheme();
    state = loadQuery(deepMerge(CFG.defaults, S.loadState(CFG.defaults)));
    if (!Array.isArray(state.applicants) || !state.applicants.length) state.applicants = clone(CFG.defaults.applicants);
    if (!Array.isArray(state.liabilities)) state.liabilities = [];
    text('rules-badge', `Pravidlá aktualizované ${formatDate(RULES.lastUpdated)}`); text('footer-update', formatDate(RULES.lastUpdated));
    renderGeneratedFields(); renderApplicants(); renderLiabilities(); bindEvents(); renderAll(false);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  ns.App = { formatEur, formatPercent, formatDuration };
})(window);
