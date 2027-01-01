const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Store } = require(process.env.OXIGRAPH_MODULE || 'oxigraph');

const group = 'https://databus.dbpedia.org/knowledge-graph-catalog/example';
const prefixes = `
  PREFIX db: <https://dataid.dbpedia.org/databus#>
  PREFIX schema: <https://schema.org/>
  PREFIX foaf: <http://xmlns.com/foaf/0.1/>
  <${group}> a db:Group ; schema:keywords "rdf", "catalog" .
`;

async function renderProfile(data) {
  const store = new Store();
  store.load(prefixes + data, { format: 'text/turtle' });
  const elements = new Map();
  let start;
  const context = vm.createContext({
    URL, URLSearchParams, console: { error() {} },
    window: { location: { search: '?id=example', origin: 'https://example.org' } },
    document: {
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, {});
        return elements.get(id);
      },
      addEventListener(type, listener) { if (type === 'DOMContentLoaded') start = listener; }
    },
    fetch: async (input) => {
      if (input === 'assets/data/license-abbreviations.json') return Response.json({});
      const url = new URL(input);
      if (url.hostname === 'moss.dev.dbpedia.link') {
        return Response.json(JSON.parse(store.query(url.searchParams.get('query'), {
          results_format: 'application/sparql-results+json'
        })));
      }
      return Response.json({ results: { bindings: [{
        kg: { value: group }, kgTitle: { value: 'Example' }
      }] } });
    }
  });
  const read = (name) => fs.readFileSync(path.join(__dirname, '../assets/js', name), 'utf8');
  vm.runInContext(read('common.js'), context);
  context.KGUtils = context.window.KGUtils;
  context.KGUtils.distributionMonitoringEndpoint = null;
  context.KGUtils.loadDownloadCounts = async () => new Map();
  vm.runInContext(read('kg.js'), context);
  await start();
  return elements.get('kg-root').innerHTML;
}

test('profile displays contact-only maintainers and keeps named contacts', async () => {
  const html = await renderProfile(`
    <${group}> schema:maintainer
      [ a foaf:Person ; foaf:mbox <mailto:contact@example.org> ],
      [ a foaf:Person ; foaf:name "Named maintainer" ; foaf:mbox <mailto:named@example.org> ],
      [ a foaf:Person ; foaf:name "Name only" ],
      [ a foaf:Person ] .
  `);
  assert.match(html, /href="mailto:contact@example.org">contact@example.org<\/a>/);
  assert.match(html, /Named maintainer \(<a[^>]+href="mailto:named@example.org">named@example.org<\/a>\)/);
  assert.match(html, /Name only/);
  assert.equal((html.match(/href="mailto:contact@example.org"/g) || []).length, 1);
  assert.doesNotMatch(html, /Unknown maintainer/);
});

test('profile retains its missing maintainer label for empty records', async () => {
  const html = await renderProfile(`<${group}> schema:maintainer [ a foaf:Person ] .`);
  assert.match(html, /Maintainer\(s\)<\/div><div>n\/a<\/div>/);
});
