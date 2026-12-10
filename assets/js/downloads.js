(function () {
  const { isIndividualKg } = window.KGUtils;
  const endpoint = "https://databus.dbpedia.org/sparql";

  function buildQuery(groups) {
    // Each file contributes once to its artifact and once to its KG. Group by
    // file before summing so equal counters on different files both contribute.
    return `PREFIX db: <https://dataid.dbpedia.org/databus#>
PREFIX dcat: <http://www.w3.org/ns/dcat#>
PREFIX dct: <http://purl.org/dc/terms/>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?kg ?bucket ?total ?incomplete ?artifactTitle ?complete
WHERE {
  {
    SELECT ?kg ?bucket (SUM(?requests) AS ?total) (MAX(?badFile) AS ?incomplete)
      (MIN(?fileBucketTitle) AS ?artifactTitle)
    WHERE {
      {
        SELECT ?kg ?bucket ?file (MAX(COALESCE(?count, 0)) AS ?requests)
          (IF(COUNT(DISTINCT ?count) > 1, 1, MAX(?invalid)) AS ?badFile)
          (MIN(STR(?title)) AS ?fileBucketTitle)
        WHERE {
          VALUES ?kg { ${groups.map((uri) => "<" + uri + ">").join(" ")} }
          FILTER EXISTS { GRAPH <https://databus.dbpedia.org/__metrics/downloads.jsonld> { ?anyFile db:downloadCount ?anyCount } }
          ?version a db:Version ; db:group ?kg .
          OPTIONAL { ?version db:artifact ?artifact }
          OPTIONAL {
            ?version dcat:distribution ?dist .
            OPTIONAL {
              ?dist db:file ?file .
              OPTIONAL { GRAPH <https://databus.dbpedia.org/__metrics/downloads.jsonld> { ?file db:downloadCount ?count } }
            }
          }
          BIND(IF(!isIRI(?artifact) || !isIRI(?file) || !BOUND(?artifact) || !BOUND(?file), 1,
            IF(!BOUND(?count), 0, IF(datatype(?count) = xsd:integer && ?count >= 0, 0, 1))) AS ?invalid)
          VALUES ?scope { 0 1 }
          BIND(IF(?scope = 0, ?kg, COALESCE(?artifact, ?kg)) AS ?bucket)
          OPTIONAL { ?bucket dct:title ?title . FILTER(isLiteral(?title)) }
        }
        GROUP BY ?kg ?bucket ?file
      }
    }
    GROUP BY ?kg ?bucket
  }
  UNION { BIND(1 AS ?complete) }
}
ORDER BY ASC(BOUND(?complete)) ?kg DESC(?bucket != ?kg)`;
  }

  // Missing entries mean unavailable. The KG row follows its artifact rows.
  async function loadDownloadCounts(groupUris) {
    const groups = [...new Set(groupUris)].filter((uri) =>
      isIndividualKg(uri) && !/[\s<>"{}|^`\\\x00-\x1f]/.test(uri));
    const results = new Map();
    if (!groups.length) return results;

    try {
      const url = new URL(endpoint);
      // Databus forwards GET parameters and status, but can hide Virtuoso's
      // partial-result headers. timeout=0 makes a query timeout an HTTP error.
      url.search = new URLSearchParams({ query: buildQuery(groups), format: "application/sparql-results+json", timeout: "0" });
      const response = await fetch(url.toString(), {
        cache: "no-store",
        headers: { Accept: "application/sparql-results+json" }
      });
      if (response.status !== 200 || response.headers.get("X-SQL-State") || response.headers.get("X-SPARQL-MaxRows")) {
        throw new Error("Databus returned failed or limited results");
      }
      const payload = await response.json();
      const rows = payload.results.bindings;
      // A server-side row cap can still return HTTP 200. Require the final
      // marker before using any aggregate rows.
      if (rows.at(-1)?.complete?.value !== "1") return results;
      const pending = new Map(groups.map((kg) => [kg, { artifacts: new Map(), valid: true }]));
      for (const row of rows.slice(0, -1)) {
        const kg = row.kg?.value;
        const entry = pending.get(kg);
        if (!entry) continue;
        const bucket = row.bucket?.value;
        const raw = row.total?.value;
        const total = Number(raw);
        if (!bucket || row.incomplete?.value !== "0" || !/^\d+$/.test(raw) || !Number.isSafeInteger(total)) {
          entry.valid = false;
        }
        if (bucket === kg) {
          if (entry.valid && entry.artifacts.size) results.set(kg, { total, artifacts: entry.artifacts });
        } else {
          entry.artifacts.set(bucket, { total, title: row.artifactTitle?.value?.trim() || "" });
        }
      }
      return results;
    } catch (error) {
      console.error("Could not load Databus file download requests:", error);
      return new Map();
    }
  }

  window.KGUtils.loadDownloadCounts = loadDownloadCounts;

  document.addEventListener("DOMContentLoaded", () => {
    const downloadTooltip = document.createElement("div");
    downloadTooltip.id = "download-tooltip";
    downloadTooltip.className = "metadata-tooltip";
    downloadTooltip.setAttribute("role", "tooltip");
    downloadTooltip.textContent = "Counts Databus file redirects across all registered versions. Direct provider downloads are excluded.";
    downloadTooltip.hidden = true;
    document.body.append(downloadTooltip);

    let active;
    let tooltip;
    function getTrigger(target) {
      const trigger = target.closest("[aria-describedby]");
      const description = trigger && document.getElementById(trigger.getAttribute("aria-describedby"));
      return description?.classList.contains("metadata-tooltip") ? trigger : null;
    }

    function show(trigger) {
      if (active && active !== trigger) hide();
      active = trigger;
      tooltip = document.getElementById(trigger.getAttribute("aria-describedby"));
      tooltip.hidden = false;
      const rect = trigger.getBoundingClientRect();
      const height = document.documentElement.clientHeight;
      if (rect.bottom <= 0 || rect.top >= height) {
        hide();
        return;
      }
      const above = Math.max(0, rect.top - 8);
      const below = Math.max(0, height - rect.bottom - 8);
      tooltip.style.maxHeight = "";
      const placeAbove = tooltip.offsetHeight <= above || above >= below;
      tooltip.style.maxHeight = (placeAbove ? above : below) + "px";
      const left = Math.min(rect.left, document.documentElement.clientWidth - tooltip.offsetWidth - 8);
      tooltip.style.left = Math.max(8, left) + "px";
      const top = placeAbove ? rect.top - tooltip.offsetHeight : rect.bottom;
      tooltip.style.top = top + "px";
    }

    function hide() {
      tooltip.hidden = true;
      active = null;
      tooltip = null;
    }

    document.addEventListener("focusin", (event) => {
      const trigger = getTrigger(event.target);
      if (trigger) show(trigger);
      else if (active) hide();
    });
    document.addEventListener("focusout", (event) => {
      if (active?.contains(event.target)) hide();
    });
    document.addEventListener("pointerover", (event) => {
      if (event.pointerType === "touch") return;
      const trigger = getTrigger(event.target);
      if (trigger && !trigger.contains(event.relatedTarget)) show(trigger);
    });
    document.addEventListener("pointerout", (event) => {
      if (event.pointerType === "touch" || !active || active.contains(document.activeElement)) return;
      if ((active.contains(event.target) || tooltip.contains(event.target)) &&
          !active.contains(event.relatedTarget) && !tooltip.contains(event.relatedTarget)) hide();
    });
    document.addEventListener("pointerdown", (event) => {
      if (event.pointerType !== "touch") return;
      const trigger = getTrigger(event.target);
      if (trigger) show(trigger);
      else if (active && !tooltip.contains(event.target)) hide();
    });
    document.addEventListener("keydown", (event) => {
      if (!active) return;
      if (event.key === "Escape") {
        hide();
        return;
      }
      if (!active.contains(event.target) || tooltip.scrollHeight <= tooltip.clientHeight ||
          event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const offsets = {
        ArrowUp: -40, ArrowDown: 40,
        PageUp: -tooltip.clientHeight, PageDown: tooltip.clientHeight,
        Home: -tooltip.scrollHeight, End: tooltip.scrollHeight
      };
      if (!Object.hasOwn(offsets, event.key)) return;
      event.preventDefault();
      tooltip.scrollTop += offsets[event.key];
    });
    window.addEventListener("scroll", (event) => {
      if (active && event.target !== tooltip) show(active);
    }, true);
    window.addEventListener("resize", () => { if (active) show(active); });
  });
})();
