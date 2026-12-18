# DBpedia KG Catalog Web

A static multi-page for a modern, interactive knowledge graph catalog.

## Pages

- `index.html`: landing page with overview statistics, top KGs, latest updates, and bubble visualization.
- `catalog.html`: filterable browsing page for all catalog entries, with domain and sort controls.
- `kg.html?id=<kg-id>`: dedicated profile page for each KG.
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

The browser suite exercises both enabled and disabled distribution monitoring by
replacing the endpoint setting in its in-memory fixture. The public configuration
is defined in `assets/js/common.js`.

### Test tooling

Use Node 20 or newer. Dependencies under `tests/` are for development only.

```sh
npm ci --prefix tests
npm --prefix tests run setup:chromium
npm --prefix tests run test:unit
npm --prefix tests run test:rdf
npm --prefix tests run test:browser
npm --prefix tests run test:screenshots
```

The browser suite serves local assets and mocked service responses through
Playwright routing. It needs no loopback listener or live services. The
screenshot command runs the browser suite and writes desktop and narrow screen
images to `tests/screenshots/`. Chromium installation requires network access.
The manual static preview above remains available.

Fixture checks do not verify live production metadata or replace screen reader
testing.
