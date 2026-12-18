(function () {
  function buildQuery(uris) {
    const groups = [...new Set(uris)].filter((uri) =>
      typeof uri === "string" &&
      /^https:\/\/databus\.dbpedia\.org\/knowledge-graph-catalog\/[a-zA-Z0-9._~%-]+$/.test(uri));
    if (!groups.length) return null;
    return `PREFIX databus: <https://dataid.dbpedia.org/databus#>
PREFIX dct: <http://purl.org/dc/terms/>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?kg (COUNT(DISTINCT ?version) AS ?releases)
WHERE {
  VALUES ?kg { ${groups.map((uri) => "<" + uri + ">").join(" ")} }
  OPTIONAL {
    ?version databus:group ?kg ; dct:issued ?issued .
    FILTER(?issued >= NOW() - "P180D"^^xsd:dayTimeDuration && ?issued <= NOW())
  }
}
GROUP BY ?kg`;
  }

  function batches(uris) {
    const unique = [...new Set(uris)];
    const result = [];
    for (let i = 0; i < unique.length; i += 25) result.push(unique.slice(i, i + 25));
    return result;
  }

  function describe(value) {
    if (value === undefined || value === null || !/^\d+$/.test(String(value))) return null;
    const count = Number(value);
    if (!Number.isSafeInteger(count)) return null;
    const label = count >= 60 ? "Very frequent" : count >= 13 ? "Frequent" :
      count >= 3 ? "Regular" : count >= 1 ? "Occasional" : "No recent updates";
    return { count, label };
  }

  window.KGFrequency = { buildQuery, describe, batches };
})();
