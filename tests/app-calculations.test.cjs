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
