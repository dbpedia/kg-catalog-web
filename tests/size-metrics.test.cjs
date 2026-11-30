const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = {
  window: {}, document: { addEventListener() {} },
  fetch: async () => ({ ok: true, json: async () => ({}) })
};
vm.runInNewContext(fs.readFileSync('assets/js/common.js', 'utf8'), context);
const utils = context.window.KGUtils;

test('valid sizes and existing decimal formatting, including measured zero', () => {
  for (const [raw, bytes, label] of [
    ['0', 0, '0 B'], ['1234', 1234, '1.2 KB'], ['2500000000', 2500000000, '2.5 GB'],
    ['+1000.00', 1000, '1.0 KB'], ['1620190760205', 1620190760205, '1.6 TB']
  ]) {
    assert.equal(utils.parseSizeBytes(raw), bytes);
    assert.equal(utils.formatBytes(bytes), label);
  }
});

test('missing, malformed, negative, fractional and unsafe sizes are unknown', () => {
  for (const raw of [undefined, null, '', ' ', '-1', 'NaN', 'Infinity', '1e3', '0x10', '1.5', 'oops', '9007199254740993']) {
    assert.equal(utils.parseSizeBytes(raw), null, String(raw));
  }
  assert.equal(utils.formatBytes(null), 'Unknown');
  assert.equal(utils.formatBytes(undefined), 'Unknown');
});

test('resolve all values without arbitrary maxima or double counting', () => {
  for (const values of [[], [undefined], ['100', '200'], ['0', '1'], ['bad', '100']]) {
    assert.equal(utils.resolveSizeValues(values), null);
  }
  assert.equal(utils.resolveSizeValues(['0', '0.0']), 0);
  assert.equal(utils.resolveSizeValues(['100', undefined, '100.00']), 100);
  const item = {};
  for (const value of ['100', '200', '100']) utils.addSizeValue(item, value);
  assert.equal(item.sizeBytes, null);
});

test('sort known sizes descending with measured zero ahead of unknown', () => {
  const items = [null, 0, 200, null, 100].map((sizeBytes) => ({ sizeBytes }));
  assert.deepEqual(items.sort(utils.compareSizes).map((item) => item.sizeBytes), [200, 100, 0, null, null]);
});

test('catalog resource and foreign/nested identifiers are not individual KGs', () => {
  assert.equal(utils.isIndividualKg(utils.CATALOG_URI + '/example'), true);
  for (const uri of [utils.CATALOG_URI, utils.CATALOG_URI + '/', utils.CATALOG_URI + '/kg/version', 'https://example.org/kg', '']) {
    assert.equal(utils.isIndividualKg(uri), false, uri);
  }
});
