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

test('HTTP errors and malformed responses show unavailable instead of an empty catalog', async () => {
  for (const failure of [
    { ok: false, status: 503 },
    { ok: true, json: async () => ({ results: {} }) },
    { ok: true, json: async () => ({ results: { bindings: {} } }) }
  ]) {
    let current = failure;
    const elements = setup(async (url) => url.includes('moss.dev') ? response([]) : current);
    await tick();
    assert.equal(elements['result-count'].textContent, 'Unavailable');
    assert.match(elements['catalog-list'].innerHTML, /Retry/);
    current = response([]);
    elements['retry-catalog'].listeners.click();
    await tick();
    assert.equal(elements['result-count'].textContent, '0 graphs');
    assert.match(elements['catalog-list'].innerHTML, /No graphs match/);
  }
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

async function loadHomepage(countResponse, domain) {
  const elements = Object.fromEntries([
    'statGraphs', 'statUpdated30', 'statTopDomain', 'statTotalSize',
    'largest-list', 'latest-list', 'recently-added-list'
  ].map((id) => [id, {}]));
  let start;
  const context = vm.createContext({
    URL, console: { error() {} },
    document: {
      getElementById: (id) => elements[id],
      querySelectorAll: () => [],
      addEventListener: (_, fn) => { start = fn; }
    },
    fetch: async (url) => {
      const query = new URL(url).searchParams.get('query');
      if (query.includes('updatedKGs')) return countResponse();
      if (query.includes('kgDatabusUri')) {
        return response([{
          kgDatabusUri: { value: group }, size: { value: '1000' },
          ...(domain === undefined ? {} : { domain: { value: domain } })
        }]);
      }
      return response([{ kg: { value: group }, kgTitle: { value: 'Example' },
        lastModified: { value: '2026-01-01T00:00:00Z' } }]);
    }
  });
  context.window = context;
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../assets/js/common.js'), 'utf8'), context);
  context.KGUtils.loadDownloadCounts = async () => new Map();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../assets/js/index.js'), 'utf8'), context);
  await start();
  return elements;
}

test('homepage uses the same missing domain label as the catalog', async () => {
  for (const domain of [undefined, '', 'Cross-domain']) {
    const elements = await loadHomepage(() => response([{ updatedKGs: { value: '2' } }]), domain);
    const label = domain || 'Domain not specified';
    assert.equal(elements.statTopDomain.textContent, label + ' (1 KGs)');
    assert.match(elements['largest-list'].innerHTML, new RegExp(label));
    assert.match(elements['latest-list'].innerHTML, new RegExp(label));
  }
});

test('homepage distinguishes unavailable update counts from zero', async () => {
  for (const [countResponse, expected] of [
    [() => response([{ updatedKGs: { value: '2' } }]), '2'],
    [() => response([{ updatedKGs: { value: '0' } }]), '0'],
    [() => response([]), 'Unavailable'],
    [() => response([{ updatedKGs: { value: 'invalid' } }]), 'Unavailable'],
    [() => ({ ok: false, status: 503 }), 'Unavailable'],
    [() => { throw new Error('offline'); }, 'Unavailable']
  ]) {
    const elements = await loadHomepage(countResponse);
    assert.equal(elements.statUpdated30.textContent, expected);
  }
});
