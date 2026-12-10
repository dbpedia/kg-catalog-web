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

- Inspect the relevant code and documentation. Confirm the intended behavior, acceptance criteria, scope, and affected repositories. Complete small, well-defined tasks autonomously once the user approves the scope.
- For issue-driven work, agree on the implementation plan and verification steps. Draft a new issue when needed and obtain approval before creating it.
- Proceed with routine edits, checks, fixes, and local handoffs within the approved implementation scope. When the user explicitly requests a step-by-step workflow, describe each major milestone and its verification steps, then obtain approval before starting it. Follow all enforced sandbox and execution permissions. Prefer the personal read-only helper when available for reads that would otherwise require execution approval. Use the standard repository tools when it is unavailable.
- Use the designated feature branch or create a descriptive one. Preserve uncommitted work. Cross-link issues and pull requests for changes spanning repositories and identify dependencies.
- At kickoff, the user may authorize commits, pushes to a designated feature branch, creation and updates of draft pull requests, and progress or handoff comments on a designated GitHub issue. That authorization covers the agreed scope and needs no further conversational approval. Ask before taking any of those actions that the user has yet to authorize. Obtain explicit approval before marking a draft pull request ready for review unless the user already authorized that transition.
- Prefer authorized GitHub issue comments for progress and handoffs. Preserve the original issue requirements. When pausing, provide a concise handoff with the current state, verification evidence, remaining tasks, and exact resume point. Include branch names, uncommitted work, skipped checks, and blockers when relevant. Record the handoff locally when posting is outside the authorized scope.
- Run the relevant repository checks before opening or updating a draft pull request. Include the behavior change, linked issues, verification results, and remaining limitations.
- Obtain explicit approval before merging a pull request, closing an issue, pushing directly to the default branch, force-pushing, deleting a branch, dispatching or rerunning a remote workflow, triggering a deployment or publication, including production data publication and production releases, performing destructive operations, making security changes, or materially expanding scope.

### Review and completion after opening a draft pull request

- Review the full PR diff against the issue’s acceptance criteria and repository guidance. Check for defects, regressions, unintended changes, and missing requirements.
- Run relevant checks and report what passed, what failed, and what was skipped, with reasons for skipped checks.
- Provide manual testing instructions with the startup commands, local URL, test cases, and expected results. If the change has no local application to start, explain how to test the affected workflow locally.
- Pause for user testing and feedback when the agreed review calls for it. Resolve feedback within the approved scope and repeat the relevant verification.
- Before requesting merge approval, summarize readiness, identify unresolved problems, and explain whether merging will trigger deployment or publication.
- When merging triggers deployment or publication, confirm that the approval explicitly covers that effect.
- After deployment, verify the live feature against the issue’s acceptance criteria and report the results. An issue is ready for closure only after the agreed completion conditions are met.
