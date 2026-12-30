(function () {
  const BASE = KGUtils.CATALOG_URI + "/";
  const DATABUS = "https://databus.dbpedia.org/sparql";
  const MOSS = "https://moss.dev.dbpedia.link/sparql";

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[c]);
  }

  function safeLink(value) {
    try {
      const url = new URL(value);
      if (url.protocol === "https:" || url.protocol === "http:") {
        return '<a href="' + escapeHtml(url.href) + '" target="_blank" rel="noopener">' +
          escapeHtml(value) + '</a>';
      }
    } catch (_) {}
    return escapeHtml(value);
  }

  function readIds() {
    const ids = [...new Set(new URLSearchParams(window.location.search).getAll("id"))];
    if (ids.length < 2 || ids.length > 4 || ids.some((id) => !/^[a-zA-Z0-9_.~-]+$/.test(id) || id === "." || id === "..")) return [];
    return ids;
  }

  async function query(endpoint, sparql) {
    const url = new URL(endpoint);
    url.searchParams.set("query", sparql);
    url.searchParams.set("format", "json");
    url.searchParams.set("timeout", "0");
    const response = await fetch(url, { headers: { Accept: "application/sparql-results+json" } });
    if (!response.ok) throw new Error("SPARQL request failed: " + response.status);
    const payload = await response.json();
    if (!Array.isArray(payload?.results?.bindings)) throw new Error("Invalid SPARQL response");
    return payload.results.bindings;
  }

  function collect(rows, ids) {
    const graphs = new Map(ids.map((id) => [BASE + id, { id, fields: Object.create(null) }]));
    rows.forEach((row) => {
      const graph = graphs.get(row.kg?.value);
      if (!graph) return;
      Object.entries(row).forEach(([key, binding]) => {
        if (key === "kg" || !binding?.value) return;
        if (!graph.fields[key]) graph.fields[key] = new Set();
        graph.fields[key].add(binding.value);
      });
    });
    return graphs;
  }

  function values(graph, field) {
    return [...(graph.fields[field] || [])].sort();
  }

  function domainLabel(value) {
    const segment = value.replace(/\/+$/, "").split(/[\/#]/).pop();
    const normalize = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    return Object.keys(KGUtils.DOMAIN_COLORS).find((label) => normalize(label) === normalize(segment)) || segment || value;
  }

  function render(root, ids, graphs, failed) {
    const ordered = ids.map((id) => graphs.get(BASE + id));
    function field(graph, key, format) {
      if (failed.has(key)) return "Unavailable";
      const items = values(graph, key);
      if (!items.length) return "Not provided";
      return items.map((value) => format ? format(value) : escapeHtml(value)).join("<br>");
    }
    const rows = [
      ["Description", (g) => field(g, "description")],
      ["Domains", (g) => field(g, "domain", (v) => escapeHtml(domainLabel(v)))],
      ["Keywords", (g) => field(g, "keyword")],
      ["Registered data size", (g) => {
        if (failed.has("size")) return "Unavailable";
        const sizes = values(g, "size");
        if (!sizes.length) return "Not provided";
        const size = KGUtils.resolveSizeValues(sizes);
        return size === null ? "Unknown" : escapeHtml(KGUtils.formatBytes(size));
      }],
      ["Registered licenses", (g) => field(g, "license", (v) => escapeHtml(KGUtils.formatLicenseInfo(v).label))],
      ["Last modified", (g) => {
        if (failed.has("modified")) return "Unavailable";
        const modified = values(g, "modified");
        if (!modified.length) return "Not provided";
        const dates = modified.filter((v) => Number.isFinite(Date.parse(v)));
        if (!dates.length) return "Unknown";
        dates.sort((a, b) => Date.parse(b) - Date.parse(a));
        return escapeHtml(KGUtils.formatDateTime(dates[0]));
      }],
      ["Registered formats", (g) => field(g, "format")],
      ["Registered downloads", (g) => field(g, "download", safeLink)],
      ["SPARQL endpoints", (g) => field(g, "endpoint", safeLink)],
      ["Maintainers", (g) => field(g, "maintainer")],
      ["Homepages", (g) => field(g, "homepage", safeLink)]
    ];
    root.innerHTML =
      (failed.size ? '<p role="status">Some metadata services could not be reached. Available fields are shown below.</p>' : "") +
      '<p class="meta">Size covers the latest registered version of each artifact and does not establish download availability. Licenses, formats and download links are collected across registered versions. Registered links do not establish current availability.</p>' +
      '<div class="comparison-scroll" tabindex="0" role="region" aria-label="Graph comparison table">' +
      '<table class="comparison-table"><thead><tr><th scope="col">Metadata</th>' +
      ordered.map((g) => '<th scope="col"><a href="kg.html?id=' + encodeURIComponent(g.id) + '">' +
        escapeHtml(values(g, "title")[0] || g.id) + '</a></th>').join("") +
      '</tr></thead><tbody>' + rows.map(([label, get]) =>
        '<tr><th scope="row">' + escapeHtml(label) + '</th>' +
        ordered.map((g) => '<td>' + get(g) + '</td>').join("") + '</tr>'
      ).join("") + '</tbody></table></div>';
  }

  document.addEventListener("DOMContentLoaded", async function () {
    const root = document.getElementById("comparison-result");
    const ids = readIds();
    if (!ids.length) {
      root.innerHTML = '<p>Select 2 to 4 valid graphs from <a href="catalog.html">Browse</a> to compare.</p>';
      return;
    }
    const uris = ids.map((id) => "<" + BASE + id + ">").join(" ");
    const prefixes = [
      "PREFIX databus: <https://dataid.dbpedia.org/databus#>",
      "PREFIX dct: <http://purl.org/dc/terms/>",
      "PREFIX dcat: <http://www.w3.org/ns/dcat#>",
      "PREFIX foaf: <http://xmlns.com/foaf/0.1/>",
      "PREFIX schema: <https://schema.org/>",
      "PREFIX void: <http://rdfs.org/ns/void#>"
    ].join("\n");
    const databusQuery = [
      prefixes,
      "SELECT DISTINCT ?kg ?title ?description ?modified ?license ?format ?download WHERE {",
      "VALUES ?kg { " + uris + " }",
      "?kg databus:account <" + KGUtils.CATALOG_URI + "> .",
      "{ { ?kg dct:title ?title }",
      "UNION { ?kg dct:description ?description }",
      "UNION { SELECT ?kg (MAX(?date) AS ?modified) WHERE {",
      "VALUES ?kg { " + uris + " } ?version databus:group ?kg ; dct:modified ?date .",
      "} GROUP BY ?kg }",
      "UNION { ?release databus:group ?kg ; dct:license ?license . }",
      "UNION { ?release databus:group ?kg ; dcat:distribution ?distribution . ?distribution databus:formatExtension ?format . }",
      "UNION { ?release databus:group ?kg ; dcat:distribution ?distribution . ?distribution dcat:downloadURL ?download . } }",
      "}"
    ].join("\n");
    const mossQuery = [
      prefixes,
      "SELECT ?kg ?size ?domain ?keyword ?endpoint ?maintainer ?homepage WHERE {",
      "VALUES ?kg { " + uris + " }",
      "?kg a databus:Group .",
      "{ { ?kg dcat:byteSize ?size }",
      "UNION { ?kg dct:subject ?domain }",
      "UNION { ?kg schema:keywords ?keyword }",
      "UNION { ?kg void:sparqlEndpoint ?endpoint }",
      "UNION { ?kg schema:maintainer ?person . ?person foaf:name ?maintainer }",
      "UNION { ?kg foaf:homepage ?homepage } }",
      "}"
    ].join("\n");
    const responses = await Promise.allSettled([query(DATABUS, databusQuery), query(MOSS, mossQuery)]);
    const failed = new Set();
    if (responses[0].status === "rejected") ["title", "description", "modified", "license", "format", "download"].forEach((k) => failed.add(k));
    if (responses[1].status === "rejected") ["size", "domain", "keyword", "endpoint", "maintainer", "homepage"].forEach((k) => failed.add(k));
    const graphs = collect(responses.flatMap((r) => r.status === "fulfilled" ? r.value : []), ids);
    render(root, ids, graphs, failed);
  });
})();
