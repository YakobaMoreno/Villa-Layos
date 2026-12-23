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

test('catálogo actual: Suite retirada y Tini 72 con tres opciones', () => {
  const run = app();
  assert.equal(run('houseCatalog().some(m=>m.id.startsWith("room2030-suite-") || m.id==="room2030-120")'),false);
  assert.equal(run('houseCatalog().filter(m=>m.provider==="Tini Living" && m.area===72).length'),3);
  assert.equal(run('houseCatalog().find(m=>m.id==="tini-72-opcion-3").price'),172580);
  run('localStorage.setItem(simStorageKey("house"),"tini-tcs702")');
  assert.equal(run('simulationSelection().house.model'),'Tini 72 · opción 2');
  run('localStorage.setItem(simStorageKey("house"),"room2030-suite-u-100")');
  assert.ok(run('simulationSelection().house && Number.isFinite(selectedBudget().budget.total)'));
});

test('modelos nuevos: archivos accesibles y presupuestos finitos, sin duplicar licencias incluidas', () => {
  const run = app();
  assert.equal(run('new Set(houseCatalog().map(m=>m.id)).size'),run('houseCatalog().length'));
  assert.equal(run('projectBudget(DATA.parcels[0],houseCatalog().find(m=>m.id==="tch-cannes")).license'),0);
  assert.ok(run('houseCatalog().filter(m=>m.price!==null).every(m=>Number.isFinite(projectBudget(DATA.parcels[0],m).total))'));
  const catalog=JSON.parse(run('JSON.stringify(houseCatalog())'));
  for(const model of catalog) {
    for(const url of [model.image,model.plan,...(model.resources||[]).map(r=>r.url)].filter(Boolean)) {
      if(url.startsWith('assets/')) assert.ok(fs.existsSync(path.join(root,url)),`${model.id}: ${url}`);
    }
  }
});

test('Cube actualizado: precio técnico integrado y aerotermia sin duplicar', () => {
  const run = app();
  assert.equal(run('housePriceWithVat(houseCatalog().find(m=>m.id==="casas-cube-250"))'),395175);
  assert.equal(run('projectBudget(DATA.parcels[0],houseCatalog().find(m=>m.id==="casas-cube-100")).chapters.find(c=>c.id==="climate").amount'),0);
  assert.equal(run('projectBudget(DATA.parcels[0],houseCatalog().find(m=>m.id==="casas-cube-100")).chapters.find(c=>c.id==="technical").amount'),0);
  assert.ok(run('projectBudget(DATA.parcels[0],houseCatalog().find(m=>m.id==="casas-cube-100")).chapters.find(c=>c.id==="foundation").amount>0'));
  assert.equal(run('houseCatalog().find(m=>m.id==="modular-home-mh-105-diseno").price'),177000);
});

test('I-HOME terminadas y planos contrastados; MH90 retirada sin romper la selección', () => {
  const run = app();
  for (const [size, price] of [[105,178500],[125,212000],[135,227000],[160,241000]]) {
    const model = JSON.parse(run(`JSON.stringify(houseCatalog().find(m=>m.id==="modular-home-i-home-${size}"))`));
    assert.equal(model.price,price);
    assert.ok(model.plan && model.image && model.resources.some(r=>r.url.endsWith('.pdf')));
  }
  assert.equal(run('houseCatalog().some(m=>m.id==="modularhome-mh90")'),false);
  run('localStorage.setItem(simStorageKey("house"),"modularhome-mh90")');
  assert.ok(run('Number.isFinite(selectedBudget().budget.total)'));
  assert.ok(run('houseCatalog().find(m=>m.id==="cidark-alaior").plan'));
});

test('Cisne: tallas y 27 precios verificados; configuración persistente y presupuesto sincronizado', () => {
  const run = app();
  for (const [id,area,price] of [['findnido-cisne',108.47,251787],['findnido-cisne-m',126.81,283158],['findnido-cisne-l',142,309140]]) {
    const model=JSON.parse(run(`JSON.stringify(houseCatalog().find(m=>m.id==="${id}"))`));
    assert.equal(model.area,area); assert.equal(model.price,price);
    assert.equal(model.configurationOptions.length,9);
    assert.ok(model.plan.endsWith('.svg'));
    assert.equal(new Set(model.configurationOptions.map(o=>o.id)).size,9);
  }
  run('localStorage.setItem(simStorageKey("house"),"findnido-cisne")');
  const before=run('selectedBudget().budget.total');
  run('localStorage.setItem(simStorageKey("configuration:findnido-cisne"),"concrete-palilleria")');
  assert.equal(run('simulationSelection().house.price'),294145);
  assert.equal(run('housePriceWithVat(simulationSelection().house)'),294145);
  assert.ok(run('selectedBudget().budget.total')>before);
  assert.equal(run('houseCatalog().find(m=>m.id==="findnido-cisne-m").price'),283158);
  assert.equal(run('houseCatalog().find(m=>m.id==="findnido-cisne-config-108").price'),373255);
  run('localStorage.setItem(simStorageKey("configuration:findnido-cisne"),"unknown")');
  assert.equal(run('simulationSelection().house.price'),251787);
});

test('Canario y Gavilán: tallas actuales, 54 combinaciones y Canario sin duplicar IVA', () => {
  const run = app();
  const cases=[
    ['findnido-canario-standard',110.2,230065],['findnido-canario-m',161,318902],['findnido-canario-l',202.55,391639],
    ['findnido-gavilan-127',126.58,259553],['findnido-gavilan-m',141.83,284260],['findnido-gavilan-l',196.69,386511]
  ];
  for (const [id,area,price] of cases) {
    const model=JSON.parse(run(`JSON.stringify(houseCatalog().find(m=>m.id==="${id}"))`));
    assert.equal(model.area,area); assert.equal(model.price,price);
    assert.equal(model.configurationOptions.length,9);
    assert.equal(new Set(model.configurationOptions.map(o=>o.id)).size,9);
    assert.ok(model.plan && fs.existsSync(path.join(root,model.plan)));
    assert.equal(run(`housePriceWithVat(houseCatalog().find(m=>m.id==="${id}"))`),price);
  }
  assert.ok(run('houseCatalog().filter(m=>m.id.startsWith("findnido-") && m.configurationOptions).every(m=>m.configurationOptions.every(o=>Number.isFinite(projectBudget(DATA.parcels[0],{...m,price:o.price}).total)))'));
  run('localStorage.setItem(simStorageKey("house"),"findnido-canario-l");localStorage.setItem(simStorageKey("configuration:findnido-canario-l"),"concrete-palilleria")');
  assert.equal(run('simulationSelection().house.price'),470735);
  run('localStorage.setItem(simStorageKey("house"),"findnido-gavilan-l");localStorage.setItem(simStorageKey("configuration:findnido-gavilan-l"),"concrete-palilleria")');
  assert.equal(run('simulationSelection().house.price'),463319);
  assert.equal(run('houseCatalog().find(m=>m.id==="findnido-canario-2hab-palilleria").price'),351220);
  assert.equal(run('houseCatalog().find(m=>m.id==="findnido-gavilan-2hab-palilleria").price'),384830);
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
