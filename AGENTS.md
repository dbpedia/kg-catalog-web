# DBpedia KG Catalog Web

This repository (`dbpedia/kg-catalog-web`) serves the catalog on GitHub Pages. Browser JavaScript queries Databus and MOSS over SPARQL. Preserve the static HTML, CSS, and JavaScript architecture and its build-free local preview.

## Pages and data

- `index.html` presents statistics and the D3 visualization. `catalog.html` handles browsing, filters, and sorting. `kg.html?id=<kg-id>` is the shareable profile URL. `submit.html`, `download.html`, and `about.html` provide guidance.
- Keep page logic in the matching script under `assets/js/`. Follow the existing function wrappers and load `common.js` first for shared `window.KGUtils` helpers. Use `assets/css/styles.css` for responsive styles and `assets/data/license-abbreviations.json` for license labels. Escape endpoint values when rendering HTML.
- Correct submitted metadata in `dbpedia/kg-catalog`, where YAML is authoritative. Keep the frontend a read-only consumer. Preserve Databus identifiers used to join MOSS records, public query parameters, and historical version references even when a download fails. Publication flags and published URLs provide no assurance of current availability.

## Statistics

- **Registered data volume** sums known distribution bytes across registered versions in the stated scope. Count each distribution once within that scope, including historical records whose files have gone offline.
- **Available data volume** counts known bytes for distributions with availability evidence meeting a stated check and freshness rule. If the services lack that evidence, show availability as unknown.
- **Latest-version data volume** counts known bytes for the selected latest version. Follow the catalog producer’s version-selection rule and state its scope for multi-artifact KGs. Latest-version bytes alone establish no download availability.
- Use existing metadata services for statistics. Catalog and individual KG sizes are retrieved as `dcat:byteSize` from MOSS. Each KG size sums known distribution file sizes for the latest registered version of each artifact; Total Data Volume is the sum of the KG sizes. These values do not establish download availability. Align labels, units, scope, and aggregation wherever the same metric appears, including rankings and visualizations. Distinguish missing or partial results from measured zero. Use a loading or unavailable state in place of hardcoded estimates.
- Coordinate changes to statistics, RDF predicates, domains, identifiers, and submission examples with `dbpedia/kg-catalog`. Check producer and consumer queries together.

## Local validation and deployment

- From the repository root run `python3 -m http.server 8000 --bind 127.0.0.1` and open `http://127.0.0.1:8000/`. There is no build step. The automated test suite under `tests/` includes shared-logic tests and fixture-based browser tests. Follow the Node version, pinned test-tool installation, and test commands in `README.md` under "Local preview and tests".
- Follow a KG from the homepage through a filtered catalog to its profile. Compare the same metric across pages, reload its direct URL, and try an unknown ID. Check missing size, failed endpoint requests, and narrow-screen navigation. Inspect browser console and network results. Live-data checks require access to both services.
- GitHub Pages serves `kg-catalog.dbpedia.org`. Preserve the root `CNAME` and relative asset paths. Deployment settings are outside this repository. Verify the configured Pages publishing source and obtain explicit approval before triggering production deployment.

## Issue-driven development workflow

- Start from the user’s idea or problem. Inspect relevant code and documentation, then clarify the intended behavior, acceptance criteria, scope, and affected repositories before implementation.
- Draft a GitHub issue with context, agreed scope, an implementation checklist, and verification steps. Refine it with the user and create it only after agreement. For an existing issue, review and refine its plan with the user before implementation.
- Break the implementation plan into clear major steps, each with proposed changes and verification steps. Approval of the overall plan authorizes planning and issue creation only; each major implementation step requires separate explicit approval.
- Before starting each major step, explain the proposed changes and how they will be verified, then wait for the user’s explicit approval. Routine edits, checks, and fixes within an approved step can proceed without additional approval. If scope changes materially, pause and agree on the revised scope with the user.
- Create a descriptive feature branch in each repository requiring changes. Preserve existing uncommitted work. For changes spanning repositories, cross-link the issues and pull requests and identify dependencies.
- Keep issue checkboxes current as implementation and verification progress. Mark work complete only when supported by the relevant checks; record failures, blockers, and skipped checks.
- After completing each major step, update the issue checklist and report what changed, verification results, and any remaining problems. Wait for the user’s explicit approval before starting the next major step.
- Before pausing, leave a handoff in the issue with completed work, remaining tasks, branch names, verification results, and concrete steps to resume. Include any uncommitted local work.
- When implementation is ready, run relevant repository checks and prepare linked draft pull requests describing the behavior change, verification results, and remaining limitations.
- Obtain explicit approval before committing or pushing. Once approved, commit and push the feature branches and open the linked draft pull requests. Never merge, deploy, or publish without explicit approval.

### Review and completion after opening a draft pull request

- Review the full PR diff against the issue’s acceptance criteria and repository guidance. Check for defects, regressions, unintended changes, and missing requirements.
- Run relevant checks and report what passed, what failed, and what was skipped, with reasons for skipped checks.
- Provide manual testing instructions with the startup commands, local URL, test cases, and expected results. If the change has no local application to start, explain how to test the affected workflow locally.
- Pause for the user’s testing and feedback. Resolve requested adjustments within the agreed scope and repeat the relevant verification. Follow the existing approval rules for major steps, material scope changes, commits, and pushes.
- Before requesting merge approval, summarize readiness, identify unresolved problems, and explain whether merging will trigger deployment or publication.
- Merge only with the user’s explicit approval. Obtain explicit approval for deployment or publication before triggering either, including when merging triggers it automatically.
- After deployment, verify the live feature against the issue’s acceptance criteria and report the results. Close the issue only when the agreed completion conditions are met.
