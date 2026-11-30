const base = 'https://databus.dbpedia.org/knowledge-graph-catalog';
const literal = (value) => ({ type: 'literal', value });
const uri = (value) => ({ type: 'uri', value });
const entries = [
  ['normal', '2500000000'], ['small', '1000'], ['zero', '0'], ['missing'],
  ['conflict', '100'], ['conflict', '200'], ['invalid', '-1'], ['no-moss'],
  ['geo-one', undefined, 'Geography & Environment'],
  ['geo-two', undefined, 'Geography & Environment']
];
const moss = entries.filter(([id]) => id !== 'no-moss').map(([id, size, domain = 'Cross-domain']) => ({
  kgDatabusUri: uri(base + '/' + id), domain: literal(domain),
  homepage: uri('https://example.org/' + id), keyword: literal('Fixture keyword'),
  ...(size === undefined ? {} : { size: literal(size) })
}));
// Duplicate joins must not affect size; the catalog row is deliberately adversarial.
moss.push({ ...moss[0], keyword: literal('Another keyword') });
moss.push({ kgDatabusUri: uri(base), domain: literal('Cross-domain'), size: literal('9999999999999') });
const databus = [...new Set(entries.map(([id]) => id))].map((id) => ({
  kg: uri(base + '/' + id), kgTitle: literal(id === 'normal' ? 'Normal <KG>' : id),
  kgDescription: literal('Metadata remains visible.'),
  lastModified: literal('2026-11-27T12:00:00Z'), addedAt: literal('2026-01-01T00:00:00Z'),
  license: uri('https://creativecommons.org/licenses/by/4.0')
}));
databus.push({ kg: uri(base), kgTitle: literal('Catalog aggregate') });
module.exports = { base, literal, moss, databus };
