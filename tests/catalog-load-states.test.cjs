const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../assets/js/catalog.js'), 'utf8');
const tick = () => new Promise((resolve) => setImmediate(resolve));
const group = 'https://databus.dbpedia.org/knowledge-graph-catalog/example';

function setup(fetch) {
  const elements = Object.fromEntries(['catalog-list', 'result-count', 'domain', 'sort', 'retry-catalog']
    .map((id) => [id, { value: '', listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; } }]));
  let start;
  const KGUtils = {
    isIndividualKg: (uri) => uri === group,
    addSizeValue() {},
    formatLicenseInfo: () => ({ label: 'n/a', href: '' }),
    colorForDomain: () => '#000', formatBytes: () => 'Unknown', formatRelative: () => 'n/a'
  };
  vm.runInNewContext(source, {
    URL, URLSearchParams, fetch, KGUtils, console: { error() {} },
    window: { location: { search: '' } },
    document: { getElementById: (id) => elements[id], addEventListener: (_, fn) => { start = fn; } }
  });
  start();
  return elements;
}

function response(bindings) {
  return { ok: true, json: async () => ({ results: { bindings } }) };
}

test('Databus failure offers a retry and a successful retry renders the catalog', async () => {
  let fail = true;
  const elements = setup(async (url) => {
    if (url.includes('moss.dev')) return response([]);
    if (fail) throw Error('offline');
    return response([{ kg: { value: group }, kgTitle: { value: 'Example' } }]);
  });
  await tick();
  assert.equal(elements['result-count'].textContent, 'Unavailable');
  assert.match(elements['catalog-list'].innerHTML, /Retry/);
  elements.domain.listeners.change();
  assert.match(elements['catalog-list'].innerHTML, /Retry/);
  fail = false;
  elements['retry-catalog'].listeners.click();
  await tick();
  assert.equal(elements['result-count'].textContent, '1 graphs');
  assert.match(elements['catalog-list'].innerHTML, /Example/);
});

test('a missing domain is described as unspecified', async () => {
  const elements = setup(async (url) => url.includes('moss.dev')
    ? response([{ kgDatabusUri: { value: group } }])
    : response([{ kg: { value: group }, kgTitle: { value: 'Example' } }]));
  await tick();
  assert.match(elements['catalog-list'].innerHTML, /Domain not specified/);
  assert.doesNotMatch(elements['catalog-list'].innerHTML, /Unknown KG/);
});

test('a successful empty result remains an empty catalog', async () => {
  const elements = setup(async () => response([]));
  await tick();
  assert.equal(elements['result-count'].textContent, '0 graphs');
  assert.match(elements['catalog-list'].innerHTML, /No graphs match/);
});
