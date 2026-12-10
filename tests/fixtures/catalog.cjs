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
function monitoringRows(query, state) {
  const group = base + '/normal';
  const version = group + '/a/2026-12-01';
  const files = ['first', 'second', 'third'];
  const complete = { complete: literal('1') };
  if (query.includes('SELECT DISTINCT ?version ?complete')) {
    return state === 'empty' ? [complete] : [{ version: uri(version) }, complete];
  }
  if (query.includes('?group ?artifact ?version ?label')) {
    return state === 'empty' ? [{ group: uri(group) }, complete] :
      [{ group: uri(group), artifact: uri(group + '/a'), version: uri(version), label: literal('2026-12-01') }, complete];
  }
  if (query.includes('?version ?distribution ?file ?source ?sha')) {
    return files.map((name) => ({ version: uri(version), distribution: uri(version + '#' + name),
      file: uri(version + '/' + name), source: uri('https://example.org/' + name) })).concat(complete);
  }
  const observations = state === 'all-pass' ? Object.fromEntries(files.map((file) => [file, {
    access: ['readable', '2026-12-04'], integrity: ['match', '2026-12-05'], comparison: ['match', '2026-12-05']
  }])) : state === 'missing' ? {} : {
    first: { access: ['readable', '2026-12-04'], integrity: ['timeout', '2026-12-05'], comparison: ['match', '2026-12-01'] },
    second: { access: ['readable', '2026-12-05'], integrity: ['match', '2026-12-05'], comparison: ['match', '2026-12-05'] }
  };
  if (query.includes('SELECT DISTINCT ?distribution ?complete')) {
    return Object.keys(observations).map((name) => ({ distribution: uri(version + '#' + name) })).concat(complete);
  }
  const mon = 'https://kg-catalog.dbpedia.org/ns/monitoring#';
  return Array.from(query.matchAll(/SELECT \((\d+) AS \?index\) \("(\w+)" AS \?view\)[^}]*mon:distribution <[^>]+#([^>]+)>/g),
    ([, index, view, name]) => {
      const result = observations[name]?.[view];
      if (!result) return null;
      const [outcome, date] = result;
      return { index: literal(index), view: literal(view), outcome: uri(mon + outcome),
        observation: uri('urn:fixture:' + name + ':' + outcome),
        checkedAt: literal(date + 'T12:00:00Z') };
    }).filter(Boolean).concat(complete);
}

module.exports = { base, literal, moss, databus, monitoringRows };
