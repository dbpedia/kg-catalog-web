const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const context = { window: {} };
vm.runInNewContext(fs.readFileSync('assets/js/kg-frequency.js', 'utf8'), context);
const { describe, buildQuery } = context.window.KGFrequency;

test('classifies release counts at each threshold', () => {
  for (const [count, label] of [[0, 'No recent updates'], [1, 'Occasional'],
    [2, 'Occasional'], [3, 'Regular'], [12, 'Regular'], [13, 'Frequent'],
    [59, 'Frequent'], [60, 'Very frequent']]) {
    assert.equal(describe(String(count)).label, label);
    assert.equal(describe(String(count)).count, count);
  }
  for (const value of [null, undefined, '', '-1', 'NaN', '1.5']) {
    assert.equal(describe(value), null);
  }
});

test('queries only distinct catalog groups and keeps zero counts', () => {
  const uri = 'https://databus.dbpedia.org/knowledge-graph-catalog/example';
  const query = buildQuery([uri, uri, 'https://evil.example/x', uri + '/version', uri + '> }']);
  assert.equal(query.split(uri).length - 1, 1);
  assert.match(query, /COUNT\(DISTINCT \?version\)/);
  assert.match(query, /OPTIONAL\s*\{/);
  assert.match(query, /P180D/);
  assert.equal(buildQuery([]), null);
});

test('splits distinct groups into bounded batches', () => {
  const { batches } = context.window.KGFrequency;
  const groups = Array.from({ length: 53 }, (_, i) => 'group-' + i);
  const result = batches([...groups, groups[0]]);
  assert.deepEqual(Array.from(result, (batch) => batch.length), [25, 25, 3]);
  assert.deepEqual(Array.from(result, (batch) => Array.from(batch)).flat(), groups);
  assert.equal(batches([]).length, 0);
});
