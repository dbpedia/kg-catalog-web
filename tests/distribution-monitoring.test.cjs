const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { Store } = require(process.env.OXIGRAPH_MODULE || 'oxigraph');

const base = 'https://databus.dbpedia.org/knowledge-graph-catalog/';
const fixture = fs.readFileSync('tests/fixtures/distribution-monitoring.ttl', 'utf8');
const prefixes = fixture.split('<demo> a')[0];

function setup({ data = fixture, extra = '', respond } = {}) {
  const store = new Store();
  store.load(data + '\n' + extra, { format: 'text/turtle' });
  const calls = [];
  const context = {
    window: {}, document: { addEventListener() {} }, URL, URLSearchParams, console: { error() {} },
    fetch: async (input, options) => {
      if (input === 'assets/data/license-abbreviations.json') return Response.json({});
      const url = new URL(input);
      assert.equal(url.pathname, '/sparql');
      assert.equal(options.cache, 'no-store');
      const query = url.searchParams.get('query');
      const moss = url.hostname === 'moss.dev.dbpedia.link';
      assert.ok(moss || url.hostname === 'databus.dbpedia.org');
      calls.push({ moss, query });
      const results = () => JSON.parse(store.query(query, { results_format: 'application/sparql-results+json' }));
      return respond ? respond(results, moss) : Response.json(results());
    }
  };
  for (const script of ['common', 'distribution-monitoring']) {
    vm.runInNewContext(fs.readFileSync('assets/js/' + script + '.js', 'utf8'), context);
  }
  return {
    calls,
    load: async (id = 'demo') => JSON.parse(JSON.stringify(await context.window.KGUtils.loadDistributionMonitoring(base + id)))
  };
}

test('selects latest per artifact and retains independent UTC dates and prior comparison', async () => {
  const { load, calls } = setup();
  const summary = await load();
  assert.equal(summary.total, 3);
  assert.equal(summary.state, 'ready');
  assert.deepEqual(summary.access, {
    checked: 2, successful: 1, unsuccessful: 1, unchecked: 1, unavailable: 0,
    outcomes: { readable: 1, restricted: 1 }, firstDate: '2026-11-27', lastDate: '2026-11-29'
  });
  assert.equal(summary.integrity.unchecked, 2);
  assert.deepEqual(summary.integrity.outcomes, { timeout: 1 });
  assert.equal(summary.integrity.lastDate, '2026-11-28');
  assert.deepEqual(summary.integrity.previousComparisons.match,
    { count: 1, firstDate: '2026-11-23', lastDate: '2026-11-23' });
  assert.equal(calls.filter(({ moss }) => !moss).length, 2);
  for (const { query } of calls.filter(({ moss }) => moss)) assert.doesNotMatch(query, /demo\/a\/v2/);
});

test('does not inherit results when a URL, file, or checksum changes', async () => {
  for (const change of [
    (data) => data.replace('dcat:downloadURL ex:one ;', 'dcat:downloadURL ex:new ;'),
    (data) => data.replace('db:file <demo/a/v10/one>', 'db:file <demo/a/v10/new>'),
    (data) => data.replace(/A{64}/, 'B'.repeat(64)),
    (data) => data.replace('<demo/a/v10#two> db:file <demo/a/v10/two> ; dcat:downloadURL ex:two .',
      '<demo/a/v10#two> db:file <demo/a/v10/two> ; dcat:downloadURL ex:two ; db:sha256sum "" .')
  ]) {
    const result = await setup({ data: change(fixture) }).load();
    assert.equal(result.access.checked, 1);
    assert.equal(result.access.unchecked, 2);
  }
});

test('ambiguous and mixed version schemes cannot establish coverage', async () => {
  for (const [segment, label] of [['v10.0', 'v10.0'], ['2026-11', '2026-11'], ['bad', '2026-02-30']]) {
    const { load } = setup({ extra: `<demo/a/${segment}> a db:Version ; db:group <demo> ;
      db:artifact <demo/a> ; dct:hasVersion "${label}" .` });
    assert.deepEqual(await load(), { state: 'unavailable', total: null });
  }
});

test('empty inventory, broken inventory, and incomplete MOSS batches stay distinct', async () => {
  assert.deepEqual(await setup().load('empty'), { state: 'empty', total: 0 });
  assert.deepEqual(await setup().load('unknown'), { state: 'unavailable', total: null });
  const missingEnd = (results) => {
    const data = results();
    data.results.bindings.pop();
    return Response.json(data);
  };
  assert.deepEqual(await setup({ respond: missingEnd }).load(), { state: 'unavailable', total: null });
  const extra = Array.from({ length: 5 }, (_, i) =>
    `<demo/b/rolling> dcat:distribution <demo/b/rolling#${i}> .
     <demo/b/rolling#${i}> db:file <demo/b/rolling/${i}> ; dcat:downloadURL <https://example.org/${i}> .`
  ).join('\n');
  let batch = 0;
  const harness = setup({ extra, respond: (results, moss) =>
    moss && [1, 3].includes(++batch) ? missingEnd(results) : Response.json(results())
  });
  const partial = await harness.load();
  assert.ok(batch >= 2);
  const failedQuery = harness.calls.filter(({ moss }) => moss)[2].query;
  const failedFiles = [...failedQuery.matchAll(/"access" AS \?view/g)].length;
  assert.equal(partial.total, 8);
  assert.equal(partial.access.unavailable, failedFiles);
  assert.equal(partial.integrity.unavailable, failedFiles);
  assert.equal(partial.access.checked + partial.access.unchecked, 8 - failedFiles);
});

test('accepts a calendar release with dot and dash separators for the same scheme', async () => {
  const data = prefixes + `
    <demo> a db:Group .
    <demo/a/older> a db:Version ; db:group <demo> ; db:artifact <demo/a> ; dct:hasVersion "2025-12-30" ;
      dcat:distribution <demo/a/older#one> .
    <demo/a/latest> a db:Version ; db:group <demo> ; db:artifact <demo/a> ; dct:hasVersion "2026.01.01" .
  `;
  assert.deepEqual(await setup({ data }).load(), { state: 'empty', total: 0 });
});
