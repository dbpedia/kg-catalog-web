# DBpedia KG Catalog Web

A static multi-page for a modern, interactive knowledge graph catalog.

## Pages

- `index.html`: landing page with overview statistics, top KGs, latest updates, and bubble visualization.
- `catalog.html`: filterable browsing page for all catalog entries, with domain and sort controls.
- `kg.html?id=<kg-id>`: dedicated profile page for each KG.
- `compare.html?id=<kg-id>&id=<kg-id>`: side-by-side metadata for two to four KGs selected in Browse. The URL can be shared.
- `submit.html`: instructions and checklist for adding a knowledge graph.
- `download.html`: guidance for downloading one KG, one version, or the full catalog.
- `about.html`: background, principles, and roadmap.

## Structure

- `assets/css/styles.css`: shared design system and responsive layout.
- `assets/data/license-abbreviations.json`: abbreviations for the different licenses.
- `assets/js/common.js`: shared utilities and navigation behavior.
- `assets/js/index.js`: landing page rendering logic and live SPARQL-backed overview data.
- `assets/js/catalog.js`: live Databus/Moss catalog loading, domain filtering, and sorting logic.
- `assets/js/kg.js`: KG profile rendering logic and live metadata enrichment.
- `assets/js/compare.js`: comparison page metadata loading and rendering.

To explore comparison locally, open Browse, select two to four graphs and choose **Compare graphs**. Selections remain when changing filters on the Browse page. The comparison shows missing fields as “Not provided” and failed service requests as “Unavailable”.

## Size metrics

**Total Data Volume** reads `dcat:byteSize` for
`https://databus.dbpedia.org/knowledge-graph-catalog` from MOSS. The producer
stores this in the `kg-catalog-metadata` entry. Individual KGs read the same
predicate on their Databus group URI. Size means the sum of known distribution
file sizes for the latest registered version of each artifact; the catalog total
is the sum of KG sizes. It does not establish download availability. The frontend
does not recompute distribution totals or fall back to all-version Databus sums.

The total shows **Loading…** until the response arrives, then a decimal byte size
or **Unavailable**. Individual missing, invalid, conflicting or unsafe numeric
sizes show **Unknown**. A measured zero shows **0 B**. Duplicate equal values are
accepted; distinct values are not resolved by taking a maximum. Unknown sizes
sort after known sizes and are omitted from largest-KG rankings. They remain in
listings, profiles and the visualization (which retains its equal-weight nodes).
The catalog aggregate resource is excluded from individual KGs.

The catalog-level production MOSS entry may be absent until populated by the
backend; **Unavailable** is expected in that case.

## Databus file download requests

The homepage lists and KG profiles show cumulative requests for files across
all registered artifacts and versions, including historical versions. Each
distinct Databus file URI contributes once to the KG total. Databus increments
the counter when it redirects a file request to the provider. Direct provider
downloads are outside that count, and a redirect can count even if the transfer
does not finish.

The browser batches the listed KGs on the homepage and queries just the selected
KG on a profile. Counts refresh on page load. A zero means the file inventory
and metrics graph were verified and the KG has no recorded requests.
Failed or incomplete lookups show **Unavailable**. A profile lists the most
downloaded artifact when multiple artifacts have a unique leader with a
positive count.

The Databus lookup sends Virtuoso's `timeout=0` parameter so execution timeouts
return an HTTP error. The browser also requires a final marker row to detect
truncated responses that Databus can return with HTTP 200.

## Local preview and tests

No build step is required:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open <http://127.0.0.1:8000/>. Live pages need MOSS and Databus access.

Distribution monitoring on KG profiles is off by default. In
`assets/js/common.js`, `distributionMonitoringEndpoint = null` suppresses the
Access checks and Integrity checks rows and skips all monitoring queries.
Existing metadata and download counts still load as usual.

To preview monitoring locally, set `distributionMonitoringEndpoint` to
`"https://moss.dev.dbpedia.link/sparql"` in your local checkout and reload the KG
profile. Keep that setting local. The browser fixtures enable monitoring in
their own local server and mock the endpoint.

To roll out monitoring, first obtain approval for production and verify that
the production MOSS SPARQL endpoint serves the monitoring data contract with
anonymous browser access and CORS. Set `distributionMonitoringEndpoint` to that
approved endpoint in the rollout change. GitHub Pages publishes from the root
of `main`, so merging that change enables monitoring on the public site.

Run the dependency-free shared-logic tests with Node 20 or newer:

```sh
node --test tests/size-metrics.test.cjs
```

Run the download-count query against a local RDF fixture with Oxigraph (test tooling only):

```sh
npm install --prefix /tmp/kg-catalog-test-tools oxigraph@0.5.2
OXIGRAPH_MODULE=/tmp/kg-catalog-test-tools/node_modules/oxigraph node --test tests/download-counts.test.cjs
```

The optional browser tests use Playwright and D3 as **test tooling only**. Install
them outside the repository, keeping the website dependency-free:

```sh
npm install --prefix /tmp/kg-catalog-test-tools playwright@1.65.1 d3@7.8.5
PLAYWRIGHT_BROWSERS_PATH=/tmp/kg-catalog-test-tools/browsers \
  node /tmp/kg-catalog-test-tools/node_modules/playwright/cli.js install chromium
PLAYWRIGHT_BROWSERS_PATH=/tmp/kg-catalog-test-tools/browsers \
PLAYWRIGHT_MODULE=/tmp/kg-catalog-test-tools/node_modules/playwright \
D3_TEST_PATH=/tmp/kg-catalog-test-tools/node_modules/d3/dist/d3.min.js \
  node --test tests/browser.test.cjs
```

Browser tests start and stop their own localhost server and mock all external
requests. Fixtures cover normal/zero/missing/invalid/conflicting values,
duplicate metadata joins, catalog-resource exclusion, endpoint failures, sorting,
rankings, visualization tooltips, profile navigation and reloads, prototype-property
and ordinary unknown IDs, related-KG domain constraints, 320/375/1280px layouts,
and keyboard/touch access to the volume explanation.
They do not verify live production metadata or replace screen-reader testing.
