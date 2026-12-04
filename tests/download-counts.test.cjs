const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { Store } = require(process.env.OXIGRAPH_MODULE || 'oxigraph');

const base = 'https://databus.dbpedia.org/knowledge-graph-catalog/';
const kg = base + 'demo';
const zero = base + 'zero';
const metrics = 'https://databus.dbpedia.org/__metrics/downloads.jsonld';
const format = 'application/sparql-results+json';
const inventory = `
  PREFIX db: <https://dataid.dbpedia.org/databus#>
  PREFIX dcat: <http://www.w3.org/ns/dcat#>
  PREFIX dct: <http://purl.org/dc/terms/>
  PREFIX ex: <https://example.org/>
  ex:old a db:Version ; db:group <${kg}> ; db:artifact ex:a ; dcat:distribution ex:d1, ex:copy .
  ex:new a db:Version ; db:group <${kg}> ; db:artifact ex:a ; dcat:distribution ex:d2 .
  ex:more a db:Version ; db:group <${kg}> ; db:artifact ex:b ; dcat:distribution ex:d1, ex:d3 .
  ex:quiet a db:Version ; db:group <${zero}> ; db:artifact ex:q ; dcat:distribution ex:d3 .
  ex:a a db:Artifact ; db:group <${kg}> ; dct:title "Primary artifact", "Second label" .
  ex:d1 db:file ex:first . ex:copy db:file ex:first .
  ex:d2 db:file ex:second . ex:d3 db:file ex:quietFile .
`;
const counters = `GRAPH <${metrics}> { ex:first db:downloadCount 4 . ex:second db:downloadCount 4 }`;

function setup(data, respond) {
  const store = new Store();
  store.load(data, {format: 'application/trig'});
  const calls = [];
  const context = {
    window: {}, document: { addEventListener() {} }, URLSearchParams, console: { error() {} },
    fetch: async (url, options) => {
      if (url === 'assets/data/license-abbreviations.json') return Response.json({});
      assert.equal(url, 'https://databus.dbpedia.org/sparql');
      const query = options.body.get('query');
      calls.push(query);
      if (respond) return respond();
      return new Response(store.query(query, {results_format: format}));
    }
  };
  for (const name of ['common', 'downloads']) {
    vm.runInNewContext(fs.readFileSync('assets/js/' + name + '.js', 'utf8'), context);
  }
  return { load: context.window.KGUtils.loadDownloadCounts, calls };
}

test('one batch sums distinct file URIs within KG and artifact scopes across versions', async () => {
  const { load, calls } = setup(inventory + counters);
  const totals = await load([kg, kg, zero, base + 'unknown']);
  assert.equal(calls.length, 1);
  assert.equal(totals.size, 2);
  assert.equal(totals.get(kg).total, 8);
  assert.equal(totals.get(kg).artifacts.get('https://example.org/a').total, 8);
  assert.equal(totals.get(kg).artifacts.get('https://example.org/a').title, 'Primary artifact');
  assert.equal(totals.get(kg).artifacts.get('https://example.org/b').total, 4);
  assert.equal(totals.get(kg).artifacts.get('https://example.org/b').title, '');
  assert.equal(totals.get(zero).total, 0);
});

test('missing metrics graph, broken inventory, or corrupt counters cannot establish a total', async () => {
  assert.equal((await setup(inventory).load([kg])).size, 0);
  for (const extra of [
    'ex:new dcat:distribution ex:missingFile .',
    `ex:broken a db:Version ; db:group <${kg}> ; db:artifact ex:a .`,
    `ex:broken a db:Version ; db:group <${kg}> ; dcat:distribution ex:d1 .`,
    `GRAPH <${metrics}> { ex:first db:downloadCount 5 }`,
    `GRAPH <${metrics}> { ex:second db:downloadCount "bad" }`
  ]) {
    const totals = await setup(inventory + counters + extra).load([kg, zero]);
    assert.equal(totals.has(kg), false, extra);
    assert.equal(totals.get(zero).total, 0, extra);
  }
});

test('failed and partial responses and invalid group URIs do not yield zero', async () => {
  for (const respond of [
    () => new Response(null, {status: 503}), () => new Response('invalid json'),
    () => { throw new Error('offline'); },
    () => Response.json({results:{bindings:[{
      kg:{value:kg}, bucket:{value:kg+'/a'}, total:{value:'4'}, incomplete:{value:'0'}
    }]}}),
    () => Response.json({}, {headers:{'X-SQL-State':'S1TAT'}})
  ]) {
    assert.equal((await setup(inventory, respond).load([kg])).size, 0);
  }
  const {load, calls} = setup(inventory);
  await load([base, base + 'x> <x', 'https://example.org/x']);
  assert.equal(calls.length, 0);
});
