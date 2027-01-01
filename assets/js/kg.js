(function () {
  const SPARQL_MOSS_ENDPOINT = "https://moss.dev.dbpedia.link/sparql";
  const SPARQL_DATABUS_ENDPOINT = "https://databus.dbpedia.org/sparql";

  const SPARQL_MOSS_QUERY = `PREFIX databus: <https://dataid.dbpedia.org/databus#>
PREFIX dcat: <http://www.w3.org/ns/dcat#>
PREFIX foaf: <http://xmlns.com/foaf/0.1/>
PREFIX dcterms: <http://purl.org/dc/terms/>
PREFIX schema: <https://schema.org/>
PREFIX void: <http://rdfs.org/ns/void#>

SELECT ?kgDatabusUri ?size ?homepage ?domain ?keyword ?sparqlEndpoint ?maintainerName ?maintainerMbox
WHERE {
  VALUES ?kgDatabusUri { <{{KG_DATABUS_URI}}> }
  ?kgDatabusUri a databus:Group .
  FILTER(STRSTARTS(STR(?kgDatabusUri), "https://databus.dbpedia.org/knowledge-graph-catalog/"))
  OPTIONAL { ?kgDatabusUri dcat:byteSize ?size . }
  OPTIONAL { ?kgDatabusUri foaf:homepage ?homepage . }
  OPTIONAL { ?kgDatabusUri dcterms:subject ?domain . }

  OPTIONAL { ?kgDatabusUri schema:keywords ?keyword . }
  OPTIONAL { ?kgDatabusUri void:sparqlEndpoint ?sparqlEndpoint . }
  OPTIONAL {
    ?kgDatabusUri schema:maintainer ?maintainer .
    OPTIONAL { ?maintainer foaf:name ?maintainerName . }
    OPTIONAL { ?maintainer foaf:mbox ?maintainerMbox . }
  }
}`;

  const KG_DATABUS_BASE_URI = "https://databus.dbpedia.org/knowledge-graph-catalog/";

  function getMossQuery(kgDatabusUri) {
    return SPARQL_MOSS_QUERY.replace("{{KG_DATABUS_URI}}", kgDatabusUri);
  }

  const SPARQL_RELATED_MOSS_QUERY = `PREFIX databus: <https://dataid.dbpedia.org/databus#>
PREFIX dcat: <http://www.w3.org/ns/dcat#>
PREFIX dcterms: <http://purl.org/dc/terms/>

SELECT ?kgDatabusUri ?size ?domain
WHERE {
  VALUES ?domain { "{{DOMAIN_VALUE}}" }
  ?kgDatabusUri a databus:Group .
  FILTER(STRSTARTS(STR(?kgDatabusUri), "https://databus.dbpedia.org/knowledge-graph-catalog/"))
  OPTIONAL { ?kgDatabusUri dcat:byteSize ?size . }
  ?kgDatabusUri dcterms:subject ?domain .
}`;

  function escapeSparqlString(value) {
    return String(value || "")
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')
      .replace(/\r/g, "\\r")
      .replace(/\n/g, "\\n");
  }

  function getRelatedMossQuery(domainValue) {
    return SPARQL_RELATED_MOSS_QUERY.replace("{{DOMAIN_VALUE}}", escapeSparqlString(domainValue));
  }

  const SPARQL_METADATA_QUERY = `PREFIX dcat: <http://www.w3.org/ns/dcat#>
PREFIX databus: <https://dataid.dbpedia.org/databus#>
PREFIX dct: <http://purl.org/dc/terms/>

SELECT ?kg ?kgTitle ?kgDescription ?lastModified (SAMPLE(?license) AS ?license)
WHERE {
  {
    SELECT ?kg ?kgDescription (MAX(?modified) AS ?lastModified)
    WHERE {
      ?kg databus:account <https://databus.dbpedia.org/knowledge-graph-catalog> .
      OPTIONAL {
        ?kg dct:description ?kgDescription .
      }
      ?version databus:group ?kg ;
               dct:modified ?modified .
    }
    GROUP BY ?kg ?kgDescription
  }

  ?kg dct:title ?kgTitle .

  OPTIONAL {
    ?version databus:group ?kg ;
             dct:license ?license .
  }
}
GROUP BY ?kg ?kgTitle ?kgDescription ?lastModified
ORDER BY DESC(?lastModified)`;

  function e(text) {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function sanitizeHref(href) {
    const raw = String(href || "").trim();
    if (!raw) return "";
    try {
      const parsed = new URL(raw, window.location.origin);
      const protocol = parsed.protocol.toLowerCase();
      if (protocol === "http:" || protocol === "https:" || protocol === "mailto:") return parsed.href;
      return "";
    } catch {
      return "";
    }
  }

  function renderDpid(dpid) {
    const value = String(dpid || "").trim();
    const href = sanitizeHref(value);
    if (!href) return "";

    return (
      '<div class="dpid" data-dpid="' +
      e(href) +
      '">' +
      '<span class="dpid-label">KG-PID</span>' +
      '<a class="dpid-value" href="' +
      e(href) +
      '" target="_blank" rel="noopener">' +
      e(href) +
      '</a>' +
      '<span class="dpid-actions">' +
      '<a class="dpid-icon-link" href="' +
      e(href) +
      '" target="_blank" rel="noopener" title="Open KG-PID in new tab" aria-label="Open KG-PID in new tab">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5h5v5M19 5l-9 9"></path><path d="M19 13v6H5V5h6"></path></svg>' +
      '</a>' +
      '<button class="dpid-icon-btn dpid-copy-btn" type="button" data-copy-value="' +
      e(href) +
      '" title="Copy KG-PID" aria-label="Copy KG-PID">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="10" height="10" rx="1"></rect><path d="M15 9V5H5v10h4"></path></svg>' +
      '</button>' +
      '<details class="dpid-help-wrap">' +
      '<summary class="dpid-icon-btn" title="What is a KG-PID?" aria-label="What is a KG-PID?">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 11v6M12 7.5v.01"></path></svg>' +
      '</summary>' +
      '<div class="dpid-help">' +
      '<strong>KG-PID</strong> is the stable Databus identifier for this KG catalog entry. Use it to refer to the Knowledge Graph independently of a particular release. The same identifier is accepted by the <a href="download.html">KG Catalog Python client</a>.' +
      '</div>' +
      '</details>' +
      '</span>' +
      '</div>'
    );
  }

  function renderMarkdown(text) {
    const source = String(text || "").trim();
    if (!source) return "";

    function parseTableRow(line) {
      const trimmed = String(line || "").trim();
      if (!trimmed.includes("|")) return [];
      let content = trimmed;
      if (content.startsWith("|")) content = content.slice(1);
      if (content.endsWith("|")) content = content.slice(0, -1);
      return content.split("|").map(function (cell) {
        return cell.trim();
      });
    }

    function isTableSeparator(line) {
      const cells = parseTableRow(line);
      if (!cells.length) return false;
      return cells.every(function (cell) {
        return /^:?-{3,}:?$/.test(cell.replace(/\s+/g, ""));
      });
    }

    function renderInline(inlineText) {
      const links = [];
      const withLinkTokens = inlineText.replace(/\[([^\]]+)\]\(([^)]+)\)/g, function (_, label, href) {
        const token = "@@LINK" + links.length + "@@";
        links.push({ label: String(label || ""), href: sanitizeHref(href) });
        return token;
      });

      let html = e(withLinkTokens);
      html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
      html = html.replace(/\*\*([\s\S]+?)\*\*/g, "<strong>$1</strong>");
      html = html.replace(/__([\s\S]+?)__/g, "<strong>$1</strong>");
      html = html.replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
      html = html.replace(/_([^_\n]+)_/g, "<em>$1</em>");

      links.forEach(function (link, index) {
        const token = "@@LINK" + index + "@@";
        const rendered = link.href
          ? '<a target="_blank" rel="noopener" href="' + e(link.href) + '">' + e(link.label) + "</a>"
          : e(link.label);
        html = html.replace(token, rendered);
      });

      html = html.replace(/\n/g, "<br>");

      return html;
    }

    const blocks = source.split(/\n\s*\n/);
    return blocks
      .map(function (block) {
        const trimmed = block.trim();
        if (!trimmed) return "";

        const lines = trimmed.split(/\n+/);
        const isTable =
          lines.length >= 2 &&
          lines[0].includes("|") &&
          isTableSeparator(lines[1]);
        const isBulletList = lines.every(function (line) {
          return /^\s*[-*]\s+/.test(line);
        });

        if (isTable) {
          const headerCells = parseTableRow(lines[0]);
          const bodyRows = lines.slice(2).filter(function (line) {
            return line.trim();
          });

          const thead =
            "<thead><tr>" +
            headerCells
              .map(function (cell) {
                return "<th>" + renderInline(cell) + "</th>";
              })
              .join("") +
            "</tr></thead>";

          const tbody =
            "<tbody>" +
            bodyRows
              .map(function (rowLine) {
                const cells = parseTableRow(rowLine);
                return (
                  "<tr>" +
                  cells
                    .map(function (cell) {
                      return "<td>" + renderInline(cell) + "</td>";
                    })
                    .join("") +
                  "</tr>"
                );
              })
              .join("") +
            "</tbody>";

          return '<div class="md-table-wrap"><table class="md-table">' + thead + tbody + "</table></div>";
        }

        if (isBulletList) {
          const items = lines
            .map(function (line) {
              return line.replace(/^\s*[-*]\s+/, "").trim();
            })
            .filter(Boolean)
            .map(function (line) {
              return "<li>" + renderInline(line) + "</li>";
            })
            .join("");
          return items ? "<ul>" + items + "</ul>" : "";
        }

        return "<p>" + renderInline(lines.join("\n")) + "</p>";
      })
      .join("");
  }

  function extractLastSegment(value) {
    const text = String(value || "").replace(/\/+$/, "");
    const hashIndex = text.lastIndexOf("#");
    const slashIndex = text.lastIndexOf("/");
    const index = Math.max(hashIndex, slashIndex);
    return index >= 0 ? text.slice(index + 1) : text;
  }

  function labelizeId(id) {
    if (!id) return "Unknown KG";
    if (/^[a-z]{2,5}$/i.test(id)) return id.toUpperCase();
    return id
      .replace(/[-_]+/g, " ")
      .replace(/\b\w/g, (m) => m.toUpperCase());
  }

  function labelizeDomain(value) {
    const segment = extractLastSegment(value);
    if (segment.toLowerCase() === "cross-domain") return "Cross-domain";
    return labelizeId(segment);
  }

  function byId(data, id) {
    return data.find((item) => item.id === id);
  }

  function renderLoading() {
    const root = document.getElementById("kg-root");
    root.innerHTML = '<section class="card detail"><h1>Loading profile...</h1><p class="lead">Fetching live data from Moss and Databus.</p></section>';
  }

  function renderNotFound(id) {
    const root = document.getElementById("kg-root");
    root.innerHTML =
      '<section class="card detail"><h1>Knowledge graph not found</h1><p class="lead">No KG with id <strong>' +
      e(id || "") +
      '</strong> was found in the live catalog data.</p><a class="btn primary" href="catalog.html">Go to browse</a></section>';
  }

  function renderDownloadStats(counts) {
    if (!counts) return "Unavailable";

    const total = e(KGUtils.formatNumber(counts.total));
    if (counts.artifacts.size < 2) return total;

    const [first, second] = [...counts.artifacts].sort((a, b) => b[1].total - a[1].total);
    const [uri, leader] = first;
    if (leader.total === 0 || leader.total === second[1].total) return total;

    const name = leader.title || labelizeId(extractLastSegment(uri)) || uri;
    return total + '<br><span class="meta">Most downloaded artifact: <strong>' +
      e(name) + '</strong> (' + e(KGUtils.formatNumber(leader.total)) + ' requests)</span>';
  }

  const monitoringDate = new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC"
  });
  const monitoringOutcomes = {
    readable: "readable", match: "matched", mismatch: "mismatched",
    restricted: "restricted", notFound: "not found", timeout: "timed out",
    incompleteTransfer: "incomplete transfer", unexpectedContent: "unexpected content",
    throttled: "throttled", httpError: "HTTP error", networkError: "network error"
  };

  function monitoringDateRange(summary) {
    if (!summary.firstDate) return "";
    const first = monitoringDate.format(new Date(summary.firstDate));
    const last = monitoringDate.format(new Date(summary.lastDate));
    if (first === last) return first;
    if (summary.firstDate.slice(0, 7) === summary.lastDate.slice(0, 7)) {
      return Number(summary.firstDate.slice(8)) + "–" + last;
    }
    return first + " – " + last;
  }

  function monitoringResult(mode, status, tone, date, details) {
    const tooltip = document.createElement("div");
    tooltip.id = "monitoring-tooltip-" + mode;
    tooltip.className = "metadata-tooltip";
    tooltip.setAttribute("role", "tooltip");
    tooltip.hidden = true;
    tooltip.textContent = details.join("\n");
    document.body.append(tooltip);

    const label = mode === "access" ? "Access checks" : "Integrity checks";
    return '<span class="monitoring-tooltip-trigger" role="group" tabindex="0" aria-label="' +
      e([label, status, date && date + " UTC"].filter(Boolean).join(". ")) + '" aria-describedby="' +
      tooltip.id + '"><span class="monitoring-status monitoring-status--' + tone + '">' + e(status) +
      ' <span class="monitoring-info" aria-hidden="true">ⓘ</span></span>' +
      (date ? '<span class="monitoring-date">' + e(date) + "</span>" : "") + "</span>";
  }

  function renderMonitoringStats(result, mode) {
    if (result?.state === "empty") {
      return monitoringResult(mode, "No registered files", "neutral", "", ["The latest registered releases contain no files."]);
    }
    if (result?.state !== "ready") {
      return monitoringResult(mode, "Monitoring unavailable", "neutral", "", ["The registered file inventory could not be verified."]);
    }
    const row = result[mode];
    let status = "Partial coverage", tone = "partial";
    if (row.unsuccessful) [status, tone] = ["Some checks unsuccessful", "failure"];
    else if (row.unavailable === result.total) [status, tone] = ["Monitoring unavailable", "neutral"];
    else if (row.unavailable) [status, tone] = ["Monitoring partly unavailable", "partial"];
    else if (row.successful === result.total) [status, tone] = ["All files passed", "success"];
    else if (!row.checked) [status, tone] = ["No checks recorded", "neutral"];

    const number = KGUtils.formatNumber;
    const details = [number(row.checked) + " of " + number(result.total) + " files checked"];
    for (const [outcome, label] of Object.entries(monitoringOutcomes)) {
      if (row.outcomes[outcome]) details.push(number(row.outcomes[outcome]) + " " + label);
    }
    if (row.unchecked) details.push(number(row.unchecked) + " unchecked");
    if (row.unavailable) details.push(number(row.unavailable) + " unavailable");
    const earlier = [];
    if (mode === "integrity") {
      for (const outcome of ["match", "mismatch"]) {
        const comparison = row.previousComparisons[outcome];
        if (comparison.count) {
          earlier.push(number(comparison.count) + " earlier checksum " + outcome +
            (comparison.count === 1 ? "" : "es") + " (" + monitoringDateRange(comparison) + " UTC)");
        }
      }
    }
    const date = monitoringDateRange(row);
    return monitoringResult(mode, status, tone, date,
      [details.join(" · "), ...(date ? ["Checked " + date + " UTC"] : []), ...earlier]);
  }

  async function loadProfileMonitoring(kgDatabusUri) {
    let result;
    try {
      await import("./distribution-monitoring.js");
      result = await KGUtils.loadDistributionMonitoring(kgDatabusUri);
    } catch (error) {
      console.error("Could not load profile monitoring:", error);
    }
    for (const mode of ["access", "integrity"]) {
      document.getElementById("profile-monitoring-" + mode).innerHTML = renderMonitoringStats(result, mode);
    }
  }

  function renderRelatedGraphs(item, candidates) {
    document.getElementById("related-graphs").innerHTML = candidates
      .filter((x) => x.domain === item.domain && x.id !== item.id)
      .sort(KGUtils.compareSizes)
      .slice(0, 7)
      .map((r) => {
        return (
          '<li class="list-item">' +
          '<div class="rank">•</div>' +
          '<div><a class="name" href="kg.html?id=' +
          encodeURIComponent(r.id) +
          '">' +
          e(r.name) +
          '</a><div class="meta">Last updated: ' +
          e(r.lastUpdated ? KGUtils.formatRelative(r.lastUpdated) : "n/a") +
          "</div></div>" +
          '<div class="value">' +
          e(KGUtils.formatBytes(r.sizeBytes)) +
          "</div>" +
          "</li>"
        );
      })
      .join("");
  }

  function renderKG(item) {
    document.title = item.name + " | KG Catalog";
    const root = document.getElementById("kg-root");

    const lastUpdatedText = item.lastUpdated
      ? e(KGUtils.formatDateTime(item.lastUpdated)) + " (" + e(KGUtils.formatRelative(item.lastUpdated)) + ")"
      : "n/a";

    const licenseInfo = KGUtils.formatLicenseInfo(item.license);
    const licenseText = licenseInfo.href
      ? '<a target="_blank" rel="noopener" href="' + e(licenseInfo.href) + '">' + e(licenseInfo.label) + "</a>"
      : e(licenseInfo.label);

    const homepageButton = item.homepage
      ? '<a class="btn primary" target="_blank" rel="noopener" href="' + e(item.homepage) + '">Homepage</a>'
      : "";
    const sparqlButton = item.sparqlEndpoint
      ? '<a class="btn secondary" target="_blank" rel="noopener" href="' + e(item.sparqlEndpoint) + '">SPARQL endpoint</a>'
      : "";
    const keywordsText = item.keywords && item.keywords.length
      ? item.keywords.map((kw) => e(kw)).join(", ")
      : "n/a";
    const maintainersText = item.maintainers && item.maintainers.length
      ? item.maintainers
          .map((maintainer) => {
            const name = e(maintainer.name);
            const email = String(maintainer.email || "").trim();
            if (!email) return name;

            const href = /^mailto:/i.test(email) ? email : "mailto:" + email;
            const label = email.replace(/^mailto:/i, "");
            const link = '<a target="_blank" rel="noopener" href="' + e(href) + '">' + e(label) + "</a>";
            return name ? name + " (" + link + ")" : link;
          })
          .join(", ")
      : "n/a";

    const descriptionHtml = renderMarkdown(item.description || "No description provided in Databus metadata.");
    const dpidHtml = renderDpid(item.kgDatabusUri);

    root.innerHTML =
      '<section class="kg-grid">' +
      '<article class="card detail">' +
      '<span class="domain-tag" style="background:' +
      e(KGUtils.colorForDomain(item.domain)) +
      '">' +
      e(item.domain) +
      "</span>" +
      '<h1 style="margin-top:.6rem;">' +
      e(item.name) +
      "</h1>" +
      dpidHtml +
      '<div class="lead">' +
      descriptionHtml +
      "</div>" +
      '<p class="meta"><strong>Keywords:</strong> ' +
      keywordsText +
      "</p>" +
      '<div class="btn-row">' +
      homepageButton +
      sparqlButton +
      "</div>" +
      '<div class="kv">' +
      '<div title="' + e(KGUtils.SIZE_DESCRIPTION) + '">KG size</div><div>' +
      e(KGUtils.formatBytes(item.sizeBytes)) +
      "</div>" +
      '<div><span role="group" aria-label="Total file downloads" tabindex="0" aria-describedby="download-tooltip">Total file downloads:</span></div>' +
      '<div id="profile-download-count" aria-live="polite">Loading…</div>' +
      "<div>Last update</div><div>" +
      lastUpdatedText +
      "</div>" +
      "<div>License</div><div>" +
      licenseText +
      "</div>" +
      "<div>Maintainer(s)</div><div>" +
      maintainersText +
      "</div>" +
      '<div class="databus-download-label">Databus KG download</div><div><a target="_blank" rel="noopener" href="' +
      e(item.kgDatabusUri || "") +
      "\">" +
      e(item.kgDatabusUri || "n/a") +
      "</a></div>" +
      (KGUtils.distributionMonitoringEndpoint ?
        '<div class="monitoring-label">Access checks</div><div class="monitoring-result" id="profile-monitoring-access" aria-live="polite">Loading…</div>' +
        '<div class="monitoring-label">Integrity checks</div><div class="monitoring-result" id="profile-monitoring-integrity" aria-live="polite">Loading…</div>' : "") +
      "</div>" +
      "</article>" +
      '<aside class="card detail">' +
      "<h2>Related graphs</h2>" +
      '<p class="meta">Same domain: ' +
      e(item.domain) +
      "</p>" +
      '<ul id="related-graphs" class="list"></ul>' +
      '<div style="margin-top:0.7rem;"><a class="btn secondary" href="catalog.html?sort=size">Browse all</a></div>' +
      "</aside>" +
      "</section>";
  }

  async function loadCatalogData(kgDatabusUri) {
    const url = new URL(SPARQL_MOSS_ENDPOINT);
    url.searchParams.set("query", getMossQuery(kgDatabusUri));
    url.searchParams.set("format", "json");

    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { Accept: "application/sparql-results+json" }
    });
    if (!response.ok) throw new Error("Moss request failed: " + response.status);

    const payload = await response.json();
    const rows = payload?.results?.bindings || [];
    const grouped = new Map();

    rows.forEach((row) => {
      const kgDatabusUri = row.kgDatabusUri?.value || "";
      const id = extractLastSegment(kgDatabusUri);
      if (!id || !KGUtils.isIndividualKg(kgDatabusUri)) return;

      const domain = labelizeDomain(row.domain?.value || "");
      const existing = grouped.get(id) || {
        id,
        name: labelizeId(id),
        domain,
        homepage: row.homepage?.value || "",
        sparqlEndpoint: row.sparqlEndpoint?.value || "",
        keywords: [],
        maintainers: [],
        sizeBytes: null,
        description: "",
        lastUpdated: "",
        license: "",
        kgDatabusUri,
        sourceDomainUri: row.domain?.value || ""
      };

      if (!grouped.has(id)) {
        grouped.set(id, existing);
      }

      KGUtils.addSizeValue(existing, row.size?.value);
      if (!existing.homepage && row.homepage?.value) existing.homepage = row.homepage.value;
      if (!existing.sparqlEndpoint && row.sparqlEndpoint?.value) existing.sparqlEndpoint = row.sparqlEndpoint.value;

      const keyword = String(row.keyword?.value || "").trim();
      if (keyword && !existing.keywords.includes(keyword)) existing.keywords.push(keyword);

      const maintainerName = String(row.maintainerName?.value || "").trim();
      const maintainerMbox = String(row.maintainerMbox?.value || "").trim();
      if (maintainerName || maintainerMbox) {
        const key = maintainerName.toLowerCase() + "|" + maintainerMbox.toLowerCase();
        const exists = existing.maintainers.some((m) => (m.name.toLowerCase() + "|" + m.email.toLowerCase()) === key);
        if (!exists) {
          existing.maintainers.push({
            name: maintainerName,
            email: maintainerMbox
          });
        }
      }
    });

    return Array.from(grouped.values());
  }

  async function loadRelatedCatalogData(domainUri) {
    if (!domainUri) return [];

    const url = new URL(SPARQL_MOSS_ENDPOINT);
    url.searchParams.set("query", getRelatedMossQuery(domainUri));
    url.searchParams.set("format", "json");

    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { Accept: "application/sparql-results+json" }
    });
    if (!response.ok) throw new Error("Related Moss request failed: " + response.status);

    const payload = await response.json();
    const rows = payload?.results?.bindings || [];
    const grouped = new Map();

    rows.forEach((row) => {
      const kgDatabusUri = row.kgDatabusUri?.value || "";
      const id = extractLastSegment(kgDatabusUri);
      if (!id || !KGUtils.isIndividualKg(kgDatabusUri)) return;

      const existing = grouped.get(id) || {
        id,
        name: labelizeId(id),
        domain: labelizeDomain(row.domain?.value || ""),
        sizeBytes: null,
        lastUpdated: "",
        kgDatabusUri,
        sourceDomainUri: row.domain?.value || ""
      };

      KGUtils.addSizeValue(existing, row.size?.value);
      grouped.set(id, existing);
    });

    return Array.from(grouped.values());
  }

  async function loadKgMetadataMap() {
    const url = new URL(SPARQL_DATABUS_ENDPOINT);
    url.searchParams.set("query", SPARQL_METADATA_QUERY);
    url.searchParams.set("format", "json");

    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { Accept: "application/sparql-results+json" }
    });
    if (!response.ok) throw new Error("Databus request failed: " + response.status);

    const payload = await response.json();
    const rows = payload?.results?.bindings || [];

    return rows.reduce((acc, row) => {
      const kgUri = row.kg?.value || "";
      const id = extractLastSegment(kgUri);
      if (!id || !KGUtils.isIndividualKg(kgUri)) return acc;

      acc[id] = {
        name: row.kgTitle?.value || labelizeId(id),
        description: row.kgDescription?.value || "",
        lastUpdated: row.lastModified?.value || "",
        license: row.license?.value || ""
      };
      return acc;
    }, Object.create(null));
  }

  document.addEventListener("DOMContentLoaded", async function () {
    const params = new URLSearchParams(window.location.search);
    const id = (params.get("id") || "").trim();
    if (!id) {
      renderNotFound(id);
      return;
    }

    renderLoading();

    try {
      const kgDatabusUri = KG_DATABUS_BASE_URI + encodeURIComponent(id);
      const [moss, databus] = await Promise.allSettled([loadCatalogData(kgDatabusUri), loadKgMetadataMap()]);
      if (moss.status === "rejected") console.error("Could not load MOSS profile metadata:", moss.reason);
      if (databus.status === "rejected") console.error("Could not load Databus profile metadata:", databus.reason);
      const catalog = moss.status === "fulfilled" ? moss.value : [];
      const metadataById = databus.status === "fulfilled" ? databus.value : Object.create(null);
      if (!byId(catalog, id) && Object.prototype.hasOwnProperty.call(metadataById, id)) {
        catalog.push({ id, kgDatabusUri, sizeBytes: null, domain: "", keywords: [], maintainers: [] });
      }
      if (!byId(catalog, id) && (moss.status === "rejected" || databus.status === "rejected")) {
        document.getElementById("kg-root").innerHTML = '<section class="card detail"><h1>Profile unavailable</h1><p>Could not load profile metadata. Please try again later.</p><a href="catalog.html">Go to browse</a></section>';
        return;
      }
      const merged = catalog.map((item) => {
        const metadata = metadataById[item.id] || {};
        return {
          ...item,
          name: metadata.name || item.name,
          description: metadata.description || item.description,
          lastUpdated: metadata.lastUpdated || item.lastUpdated,
          license: metadata.license || item.license
        };
      });

      const item = byId(merged, id);
      if (!item) {
        renderNotFound(id);
        return;
      }

      renderKG(item);
      renderRelatedGraphs(item, merged);
      if (KGUtils.distributionMonitoringEndpoint) loadProfileMonitoring(item.kgDatabusUri);
      KGUtils.loadDownloadCounts([item.kgDatabusUri]).then((counts) => {
        document.getElementById("profile-download-count").innerHTML = renderDownloadStats(counts.get(item.kgDatabusUri));
      });

      try {
        const relatedCatalog = await loadRelatedCatalogData(item.sourceDomainUri);
        const related = relatedCatalog.map((relatedItem) => {
          const metadata = metadataById[relatedItem.id] || {};
          return {
            ...relatedItem,
            name: metadata.name || relatedItem.name,
            lastUpdated: metadata.lastUpdated || relatedItem.lastUpdated,
            license: metadata.license || relatedItem.license
          };
        });
        renderRelatedGraphs(item, related);
      } catch (error) {
        console.error("Could not load related KG data:", error);
      }
    } catch (error) {
      console.error("Could not load KG profile data:", error);
      renderNotFound(id);
    }
  });

  document.addEventListener("click", function (event) {
    const button = event.target instanceof Element ? event.target.closest(".dpid-copy-btn") : null;
    if (!button) return;

    const value = String(button.getAttribute("data-copy-value") || "").trim();
    if (!value || !navigator.clipboard?.writeText) return;

    navigator.clipboard.writeText(value).then(function () {
      const oldLabel = button.getAttribute("aria-label") || "Copy KG-PID";
      const oldTitle = button.getAttribute("title") || "Copy KG-PID";
      button.setAttribute("aria-label", "Copied");
      button.setAttribute("title", "Copied");
      button.classList.add("copied");

      window.setTimeout(function () {
        button.setAttribute("aria-label", oldLabel);
        button.setAttribute("title", oldTitle);
        button.classList.remove("copied");
      }, 1200);
    });
  });
})();
