const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.join(__dirname, '..');
function app() {
  const saved = new Map();
  const context = vm.createContext({ Intl, localStorage: {
    getItem: (key) => saved.has(key) ? saved.get(key) : null,
    setItem: (key, value) => saved.set(key, String(value))
  } });
  const source = fs.readFileSync(path.join(root, 'assets/app.js'), 'utf8');
  vm.runInContext(source.slice(0, source.lastIndexOf('init().catch')), context);
  context.inputData = JSON.parse(fs.readFileSync(path.join(root, 'data/project-data.json'), 'utf8'));
  vm.runInContext('DATA = inputData', context);
  return (code) => vm.runInContext(code, context);
}

test('el presupuesto usa ingresos netos y descuenta la reserva una vez', () => {
  const run = app();
  const before = run('selectedBudget().budget.budgetReference');
  assert.equal(before, run('dynamicBudgetReference()'));
  run('localStorage.setItem("villa-layos-income:reserve-enabled", "1"); localStorage.setItem("villa-layos-income:reserve", "20000")');
  assert.equal(run('selectedBudget().budget.budgetReference'), before - 20000);
  assert.equal(run('selectedBudget().budget.delta'), run('dynamicBudgetReference() - selectedBudget().budget.total'));
});

test('tarjetas: precio con IVA sin duplicarlo y etiquetas compactas', () => {
  const run = app();
  assert.equal(run('housePriceWithVat(houseCatalog().find(m=>m.id==="casas-cube-100"))'),188760);
  assert.equal(run('housePriceWithVat(houseCatalog().find(m=>m.id==="casaredia-universal-112"))'),167400);
  assert.match(run('modelCardPrice(houseCatalog().find(m=>m.id==="casas-cube-100"))'),/IVA incluido\*$/);
  assert.doesNotMatch(run('modelCardPrice(houseCatalog().find(m=>m.id==="casaredia-universal-112"))'),/\*/);
  assert.equal(run('modelCardPrice({price:null})'),'Precio pendiente');
});

test('el cálculo municipal utiliza el suelo y el tipo editados', () => {
  const run = app();
  run('localStorage.setItem(incomeStorageKey(DATA.incomeAssets[0].id, "cadastralLandValue"), "0")');
  assert.equal(run('incomeNet(DATA.incomeAssets[0]).municipalTax'), 0);
  run('localStorage.setItem(incomeStorageKey(DATA.incomeAssets[0].id, "cadastralLandValue"), "44122.17"); localStorage.setItem(incomeStorageKey(DATA.incomeAssets[0].id, "municipalTaxRate"), "0")');
  assert.equal(run('incomeNet(DATA.incomeAssets[0]).municipalTax'), 0);
});

test('los importes inválidos no generan presupuesto NaN ni una reserva negativa', () => {
  const run = app();
  run('localStorage.setItem(incomeStorageKey(DATA.incomeAssets[0].id, "salePrice"), "incorrecto"); localStorage.setItem("villa-layos-income:reserve-enabled", "1"); localStorage.setItem("villa-layos-income:reserve", "-5000")');
  assert.equal(run('incomeReserve()'), 0);
  assert.ok(run('Number.isFinite(dynamicBudgetReference())'));
});

test('el usuario puede desmarcar un documento disponible sin alterar el valor inicial', () => {
  const run = app();
  assert.equal(run('docComplete("parcela", {name:"Anuncio",status:"disponible"})'), true);
  run('localStorage.setItem(docStorageKey("parcela", "Anuncio"), "0")');
  assert.equal(run('docComplete("parcela", {name:"Anuncio",status:"disponible"})'), false);
});

test('plusvalías según fecha de devengo y método más favorable', () => {
  const run = app();
  assert.equal(run('incomeNet(DATA.incomeAssets[0]).municipalTax'),2095.80);
  assert.equal(run('incomeNet(DATA.incomeAssets[1]).municipalTax'),395.62);
  run('DATA.incomeAssets.forEach(a=>a.saleDate="2026-12-22")');
  assert.equal(run('incomeNet(DATA.incomeAssets[0]).municipalTax'),2647.33);
  assert.equal(run('incomeNet(DATA.incomeAssets[1]).municipalTax'),659.36);
  run('DATA.incomeAssets[0].salePrice=80001');
  assert.equal(run('incomeNet(DATA.incomeAssets[0]).municipalTax'),.17);
  run('DATA.incomeAssets[0].salePrice=79999');
  assert.equal(run('incomeNet(DATA.incomeAssets[0]).municipalTax'),0);
});

test('IRPF progresivo conjunto y gastos fiscalmente computables', () => {
  const run = app();
  assert.equal(run('savingsTax(6000)'),1140);
  assert.equal(run('savingsTax(50000)'),10380);
  assert.equal(run('savingsTax(300000)'),71880);
  assert.equal(run('incomeCalculations().reduce((s,a)=>s+a.capitalGainTax,0)'),run('savingsTax(incomeCalculations().reduce((s,a)=>s+a.taxableGain,0))'));
  const gain=run('incomeNet(DATA.incomeAssets[1]).gain');
  run('DATA.incomeAssets[1].mortgage=0');
  assert.equal(run('incomeNet(DATA.incomeAssets[1]).gain'),gain);
  run('DATA.incomeAssets[1].acquisitionCosts=1000; DATA.incomeAssets[1].depreciation=3000');
  assert.equal(run('incomeNet(DATA.incomeAssets[1]).gain'),gain+2000);
});

test('la antigua casilla de reinversión no elimina IRPF sin acreditar requisitos', () => {
  const run = app();
  run('localStorage.setItem(incomeStorageKey(DATA.incomeAssets[1].id,"reinvestment"),"1")');
  assert.equal(run('incomeNet(DATA.incomeAssets[1]).exemptGain'),0);
  run('localStorage.setItem(incomeStorageKey(DATA.incomeAssets[1].id,"lastHabitualDate"),"2026-01-01"); DATA.incomeAssets[1].reinvestmentAmount=100000');
  assert.ok(run('incomeNet(DATA.incomeAssets[1]).exemptGain>0 && incomeNet(DATA.incomeAssets[1]).exemptGain<incomeNet(DATA.incomeAssets[1]).gain'));
  run('localStorage.setItem(incomeStorageKey(DATA.incomeAssets[1].id,"lastHabitualDate"),"2020-01-01")');
  assert.equal(run('incomeNet(DATA.incomeAssets[1]).exemptGain'),0);
});

test('fechas inexistentes no se verifican ni propagan NaN', () => {
  const run = app();
  for(const date of ['2026-02-31','2026-99-99','2010-01-01']) {
    run(`DATA.incomeAssets[0].saleDate=${JSON.stringify(date)}`);
    assert.equal(run('incomeNet(DATA.incomeAssets[0]).verified'),false);
    assert.ok(run('Number.isFinite(dynamicBudgetReference())'));
  }
});

test('tarifa anual conjunta y ejercicios separados, sin plusvalía para aislar IRPF', () => {
  const run = app();
  assert.equal(run('cents(incomeCalculations().reduce((s,a)=>s+a.capitalGainTax,0))'),69317.32);
  run('DATA.incomeAssets.forEach(a=>a.municipalTaxRate=0)');
  assert.equal(run('cents(incomeCalculations().reduce((s,a)=>s+a.capitalGainTax,0))'),69990);
  run('DATA.incomeAssets[1].saleDate="2025-09-30"');
  assert.equal(run('cents(incomeCalculations().reduce((s,a)=>s+a.capitalGainTax,0))'),65150);
});
