(function () {
  const { isIndividualKg, distributionMonitoringEndpoint: moss } = window.KGUtils;
  const databus = "https://databus.dbpedia.org/sparql";
  const catalog = "https://databus.dbpedia.org/knowledge-graph-catalog";
  const inventoryPrefixes = `PREFIX db: <https://dataid.dbpedia.org/databus#>
PREFIX dcat: <http://www.w3.org/ns/dcat#>
PREFIX dct: <http://purl.org/dc/terms/>`;
  const mon = "https://kg-catalog.dbpedia.org/ns/monitoring#";
  const sha256 = /^[a-f0-9]{64}$/i;
  const failures = new Set(["unexpectedContent", "incompleteTransfer", "restricted",
    "notFound", "throttled", "timeout", "httpError", "networkError"]);
  const batchSize = 6;

  function iri(value) {
    if (!/^https?:\/\/[^/]/i.test(value) || /[\s<>"{}|`^\\\u0000-\u001f]/.test(value)) {
      throw new Error("Invalid monitoring IRI");
    }
    return "<" + value + ">";
  }

  async function queryRows(endpoint, prefixes, fields, pattern) {
    const query = `${prefixes}
SELECT DISTINCT ${fields} ?complete WHERE {
  { ${pattern} } UNION { BIND(1 AS ?complete) }
}
ORDER BY ASC(BOUND(?complete))`;
    const url = new URL(endpoint);
    url.search = new URLSearchParams({ query, format: "application/sparql-results+json", timeout: "0" });
    const response = await fetch(url.toString(), {
      cache: "no-store",
      headers: { Accept: "application/sparql-results+json" }
    });
    if (response.status !== 200 || response.headers.get("X-SQL-State") || response.headers.get("X-SPARQL-MaxRows")) {
      throw new Error("Monitoring query failed or was limited");
    }
    const rows = (await response.json()).results.bindings;
    if (rows.at(-1)?.complete?.value !== "1") throw new Error("Incomplete monitoring query");
    return rows.slice(0, -1);
  }

  function versionKey(label) {
    const date = /^(\d{4})([-.])(\d{2})(?:\2(\d{2})(?:\.(\d+)\.(\d+)\.(\d+))?)?$/.exec(label);
    if (date) {
      const year = Number(date[1]), month = Number(date[3]), day = Number(date[4] || 1);
      const calendar = new Date(0);
      calendar.setUTCFullYear(year, month - 1, day);
      if (!year || calendar.getUTCFullYear() !== year ||
          calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day) {
        throw new Error("Invalid calendar version");
      }
      return { scheme: date[4] ? "day" : "month", parts: [year, month, day, ...date.slice(5).filter((part) => part !== undefined).map(BigInt)] };
    }
    if (!/^v?[0-9]+(?:\.[0-9]+)*$/.test(label)) throw new Error("Unsupported version label");
    const parts = label.replace(/^v/, "").split(".").map(BigInt);
    while (parts.length > 1 && parts.at(-1) === 0n) parts.pop();
    return { scheme: "numeric", parts };
  }

  function compareParts(a, b) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    }
    return a.length - b.length;
  }

  async function latestVersions(group) {
    const [rows, accountRows] = await Promise.all([
      queryRows(databus, inventoryPrefixes, "?group ?artifact ?version ?label", `
        VALUES ?group { ${iri(group)} }
        ?group a db:Group ; db:account ${iri(catalog)} .
        OPTIONAL {
          ?version a db:Version ; db:group ?group .
          OPTIONAL { ?version db:artifact ?artifact }
          OPTIONAL { ?version dct:hasVersion ?label }
        }`),
      // A newer release with a missing group link would be invisible in the group query.
      queryRows(databus, inventoryPrefixes, "?version", `
        ?version a db:Version ; db:account ${iri(catalog)} .
        FILTER (STRSTARTS(STR(?version), ${JSON.stringify(group + "/")}))
      `)
    ]);
    if (!rows.length) throw new Error("Missing registered KG");
    const artifacts = new Map();
    const grouped = new Set();
    for (const row of rows) {
      if (!row.version) continue;
      const artifact = row.artifact?.value, version = row.version.value, label = row.label?.value;
      if (row.artifact?.type !== "uri" || row.version.type !== "uri" ||
          !["literal", "typed-literal"].includes(row.label?.type) ||
          artifact.slice(0, artifact.lastIndexOf("/")) !== group ||
          version.slice(0, version.lastIndexOf("/")) !== artifact) throw new Error("Incomplete release identity");
      if (!artifacts.has(artifact)) artifacts.set(artifact, new Map());
      const versions = artifacts.get(artifact);
      if (versions.has(version) && versions.get(version) !== label) throw new Error("Conflicting version labels");
      versions.set(version, label);
      grouped.add(version);
    }
    if (grouped.size !== accountRows.length || accountRows.some((row) =>
      row.version?.type !== "uri" || !grouped.has(row.version.value))) {
      throw new Error("Inconsistent catalog version inventory");
    }
    return Array.from(artifacts.values(), (versions) => {
      if (versions.size === 1) return versions.keys().next().value;
      const ranked = Array.from(versions, ([version, label]) => ({ version, ...versionKey(label) }));
      if (ranked.some((entry) => entry.scheme !== ranked[0].scheme)) throw new Error("Mixed version schemes");
      ranked.sort((a, b) => compareParts(b.parts, a.parts));
      if (!compareParts(ranked[0].parts, ranked[1].parts)) throw new Error("Ambiguous latest version");
      return ranked[0].version;
    });
  }

  async function loadRegistrations(versions) {
    const rows = await queryRows(databus, inventoryPrefixes, "?version ?distribution ?file ?source ?sha", `
      VALUES ?version { ${versions.map(iri).join(" ")} }
      OPTIONAL {
        ?version dcat:distribution ?distribution .
        OPTIONAL { ?distribution db:file ?file }
        OPTIONAL { ?distribution dcat:downloadURL ?source }
        OPTIONAL { ?distribution db:sha256sum ?sha }
      }`);
    const seen = new Set();
    const registrations = new Map();
    const byIdentity = new Map();
    for (const row of rows) {
      const version = row.version?.value;
      if (!versions.includes(version)) throw new Error("Unexpected release inventory");
      seen.add(version);
      if (!row.distribution) continue;
      const distribution = row.distribution.value, file = row.file?.value, source = row.source?.value;
      const key = JSON.stringify([version, distribution]);
      const registration = { version, distribution, file, source, sha: row.sha?.value, results: {} };
      if (sha256.test(registration.sha || "")) registration.sha = registration.sha.toLowerCase();
      registration.unavailable = row.distribution.type !== "uri" || !distribution.startsWith(version + "#") ||
        row.file?.type !== "uri" || !file.startsWith(version + "/") || row.source?.type !== "uri" ||
        Boolean(row.sha && row.sha.type !== "literal" && row.sha.type !== "typed-literal");
      const current = registrations.get(key) || registration;
      if (current !== registration) current.unavailable = true;
      else registrations.set(key, current);
      // Check every candidate, even when another row already made its part ambiguous.
      for (const field of ["file", "source"]) {
        if (row[field]?.type !== "uri") continue;
        const identity = JSON.stringify([version, field, row[field].value]);
        const prior = byIdentity.get(identity);
        if (prior && prior !== current) {
          prior.unavailable = true;
          current.unavailable = true;
        } else if (!prior) byIdentity.set(identity, current);
      }
    }
    if (seen.size !== versions.length) throw new Error("Missing release inventory");
    return [...registrations.values()];
  }

  function observationPattern(group, registrations) {
    return registrations.flatMap(({ version, distribution, file, source, sha }, index) => {
      const checksum = sha === undefined
        ? "FILTER NOT EXISTS { ?observation mon:publishedSha256 ?recorded }"
        : `?observation mon:publishedSha256 ${JSON.stringify(sha)} .`;
      return ["access", "integrity", "comparison"].map((view) => `{
        SELECT (${index} AS ?index) ("${view}" AS ?view) ?observation ?checkedAt ?outcome WHERE {
          ?observation a mon:Check ; mon:group ${iri(group)} ; mon:version ${iri(version)} ;
            mon:distribution ${iri(distribution)} ; mon:file ${iri(file)} ; mon:sourceUrl ${iri(source)} ;
            mon:checkType mon:${view === "access" ? "access" : "integrity"} ;
            mon:checkedAt ?checkedAt ; mon:outcome ?outcome .
          ${checksum}
          ${view === "comparison" ? "FILTER (?outcome IN (mon:match, mon:mismatch))" : ""}
        } ORDER BY DESC(?checkedAt) DESC(STR(?observation)) LIMIT 1
      }`);
    }).join(" UNION ").split("\n").map((line) => line.trim()).join(" ");
  }

  async function loadObservations(registrations, pattern) {
    const rows = await queryRows(moss, `PREFIX mon: <${mon}>`, "?index ?view ?observation ?checkedAt ?outcome", `
      { ${pattern} }`);
    for (const row of rows) {
      const registration = registrations[Number(row.index?.value)];
      const view = row.view?.value, value = row.outcome?.value || "";
      const outcome = value.slice(mon.length), observation = row.observation?.value;
      const time = Date.parse(row.checkedAt?.value);
      const allowed = view === "access" ? outcome === "readable" : ["match", "mismatch"].includes(outcome);
      if (!registration || !["access", "integrity", "comparison"].includes(view) ||
          registration.results[view] || row.observation?.type !== "uri" || !Number.isFinite(time) ||
          !value.startsWith(mon) || !(allowed || (view !== "comparison" && failures.has(outcome)))) {
        throw new Error("Invalid monitoring observation");
      }
      registration.results[view] = { observation, outcome, date: new Date(time).toISOString().slice(0, 10) };
    }
  }

  async function registrationsWithChecks(group, registrations) {
    try {
      // The exact match still happens in the observation queries. This avoids
      // per-file queries for a KG whose pilot coverage is sparse.
      const rows = await queryRows(moss, `PREFIX mon: <${mon}>`, "?distribution", `
        ?observation a mon:Check ; mon:group ${iri(group)} ; mon:distribution ?distribution .
      `);
      if (rows.some((row) => row.distribution?.type !== "uri")) throw new Error("Invalid monitoring inventory");
      const observed = new Set(rows.map((row) => row.distribution.value));
      return registrations.filter((registration) => observed.has(registration.distribution));
    } catch {
      return registrations;
    }
  }

  function summarize(registrations, mode) {
    const summary = { checked: 0, successful: 0, unsuccessful: 0, unchecked: 0, unavailable: 0, outcomes: {} };
    const dates = [], comparisons = { match: [], mismatch: [] };
    for (const registration of registrations) {
      const check = registration.results[mode];
      if (registration.unavailable) summary.unavailable++;
      else if (!check) summary.unchecked++;
      else {
        summary.checked++;
        const success = check.outcome === (mode === "access" ? "readable" : "match");
        summary[success ? "successful" : "unsuccessful"]++;
        summary.outcomes[check.outcome] = (summary.outcomes[check.outcome] || 0) + 1;
        dates.push(check.date);
        const comparison = registration.results.comparison;
        if (mode === "integrity" && !success && comparison && comparison.observation !== check.observation) {
          comparisons[comparison.outcome].push(comparison.date);
        }
      }
    }
    const range = (values) => {
      values.sort();
      return { firstDate: values[0] ?? null, lastDate: values.at(-1) ?? null };
    };
    Object.assign(summary, range(dates));
    if (mode === "integrity") {
      summary.previousComparisons = Object.fromEntries(Object.entries(comparisons).map(([outcome, values]) =>
        [outcome, { count: values.length, ...range(values) }]));
    }
    return summary;
  }

  async function loadDistributionMonitoring(group) {
    try {
      if (!isIndividualKg(group)) throw new Error("Invalid catalog group");
      const versions = await latestVersions(group);
      const registrations = [];
      for (let i = 0; i < versions.length; i += batchSize) {
        registrations.push(...await loadRegistrations(versions.slice(i, i + batchSize)));
      }
      if (!registrations.length) return { state: "empty", total: 0 };
      const eligible = await registrationsWithChecks(group, registrations.filter((registration) => !registration.unavailable));
      for (let i = 0; i < eligible.length;) {
        const pending = [];
        while (pending.length < 3 && i < eligible.length) {
          let batch = eligible.slice(i, i + batchSize);
          try {
            let pattern = observationPattern(group, batch);
            // Leave room for the request URL and query wrapper under the proxy's request-line limit.
            while (batch.length > 1 && encodeURIComponent(pattern).length > 7000) {
              batch = batch.slice(0, -1);
              pattern = observationPattern(group, batch);
            }
            pending.push(loadObservations(batch, pattern).catch(() => {
              batch.forEach((registration) => { registration.unavailable = true; });
            }));
          } catch {
            batch.forEach((registration) => { registration.unavailable = true; });
          }
          i += batch.length;
        }
        await Promise.all(pending);
      }
      return { state: "ready", total: registrations.length,
        access: summarize(registrations, "access"), integrity: summarize(registrations, "integrity") };
    } catch {
      return { state: "unavailable", total: null };
    }
  }

  window.KGUtils.loadDistributionMonitoring = loadDistributionMonitoring;
})();
