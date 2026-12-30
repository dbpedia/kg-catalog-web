const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { Store } = require(process.env.OXIGRAPH_MODULE || 'oxigraph');

const base = 'https://databus.dbpedia.org/knowledge-graph-catalog';
const prefixes = `
  PREFIX db: <https://dataid.dbpedia.org/databus#>
  PREFIX dct: <http://purl.org/dc/terms/>
  PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
  PREFIX ex: <https://example.org/>
`;
const timestamp = '"2026-12-01T12:00:00Z"^^xsd:dateTime';
const catalog = fs.readFileSync('assets/js/catalog.js', 'utf8');
const common = fs.readFileSync('assets/js/common.js', 'utf8');

async function renderCatalog(data) {
  const store = new Store();
  store.load(prefixes + data, { format: 'text/turtle' });
  const elements = Object.fromEntries(['catalog-list', 'result-count', 'domain', 'sort']
    .map((id) => [id, { value: '', addEventListener() {} }]));
  let start;
  const context = {
    URL, URLSearchParams, console: { error(...args) { throw Error(args.join(" ")); } },
    document: { addEventListener(_, fn) { start = fn; }, getElementById(id) { return elements[id]; } },
    fetch: async (input) => {
      if (input === 'assets/data/license-abbreviations.json') return Response.json({});
      const url = new URL(input);
      if (url.hostname === 'moss.dev.dbpedia.link') return Response.json({ results: { bindings: [] } });
      const query = url.searchParams.get('query');
      return Response.json(JSON.parse(store.query(query, { results_format: 'application/sparql-results+json' })));
    }
  };
  context.window = context;
  context.location = { search: '' };
  vm.runInNewContext(common, context);
  vm.runInNewContext(catalog, context);
  await start();
  return { count: elements['result-count'].textContent, html: elements['catalog-list'].innerHTML };
}

test('catalog shows one card with both licenses for a graph', async () => {
  const result = await renderCatalog(`
    <${base}/example> db:account <${base}> ; dct:title "Example" .
    ex:a db:group <${base}/example> ; dct:modified ${timestamp} ; dct:issued ${timestamp} ; dct:license <https://creativecommons.org/licenses/by/4.0/> .
    ex:b db:group <${base}/example> ; dct:modified ${timestamp} ; dct:issued ${timestamp} ; dct:license <https://creativecommons.org/publicdomain/zero/1.0/> .
  `);
  assert.equal(result.count, '1 graphs');
  assert.match(result.html, /CC BY 4\.0/);
  assert.match(result.html, /CC0 1\.0/);
});

test('catalog retains a graph without license metadata', async () => {
  const result = await renderCatalog(`
    <${base}/example> db:account <${base}> ; dct:title "Example" .
    ex:a db:group <${base}/example> ; dct:modified ${timestamp} ; dct:issued ${timestamp} .
  `);
  assert.equal(result.count, '1 graphs');
  assert.match(result.html, /License: n\/a/);
});
