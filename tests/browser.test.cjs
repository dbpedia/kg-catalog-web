// Optional dev tooling only; the website itself has no npm dependencies.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fixture = require('./fixtures/catalog.cjs');
const d3Path = process.env.D3_TEST_PATH || path.join(path.dirname(require.resolve('d3')), '../dist/d3.min.js');
const root = path.resolve(__dirname, '..');

function eventually(page, fn, arg) { return page.waitForFunction(fn, arg); }

test('fixture browser checks', async (t) => {
  let monitoringEnabled = false;
  const server = http.createServer((req, res) => {
    const file = path.join(root, new URL(req.url, 'http://localhost').pathname.replace(/^\//, '') || 'index.html');
    fs.readFile(file, (err, content) => {
      if (err) { res.writeHead(404); res.end(); return; }
      const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json' };
      res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
      if (monitoringEnabled && file === path.join(root, 'assets/js/common.js')) {
        content = content.toString().replace('const distributionMonitoringEndpoint = null;',
          'const distributionMonitoringEndpoint = "https://moss.dev.dbpedia.link/sparql";');
      }
      res.end(content);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let totalValues = ['2500000000'];
  let failMoss = false;
  let failDatabus = false;
  let delayTotal = false;
  let releaseTotal;
  let delayDownloads = false;
  let releaseDownloads;
  let failDownloads = false;
  let delayRelated = false;
  let releaseRelated;
  let monitoringState = 'missing';
  let delayMonitoring = false;
  let releaseMonitoring;
  const downloadBatches = [];
  const queries = [];
  const relatedResponses = [];
  const isMonitoringQuery = (query) => query.includes('?group ?artifact ?version ?label') ||
    query.includes('SELECT DISTINCT ?version ?complete') || query.includes('?version ?distribution ?file ?source ?sha') ||
    query.includes('PREFIX mon:');
  const routeFixture = async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/sparql') {
      const query = url.searchParams.get('query');
      queries.push({ host: url.host, query });
      const isMoss = url.host === 'moss.dev.dbpedia.link';
      if (isMoss ? failMoss : failDatabus) return route.fulfill({ status: 503, body: 'Fixture failure' });
      let rows;
      if (isMonitoringQuery(query)) {
        if (monitoringState === (isMoss ? 'moss-failure' : 'databus-failure')) {
          return route.fulfill({ status: 503, body: 'Monitoring fixture failure' });
        }
        if (delayMonitoring && query.includes('?group ?artifact ?version ?label')) {
          await new Promise((resolve) => { releaseMonitoring = resolve; });
        }
        rows = fixture.monitoringRows(query, monitoringState);
      } else if (query.includes('db:downloadCount')) {
        assert.equal(isMoss, false);
        assert.equal(route.request().method(), 'GET');
        assert.equal(url.searchParams.get('timeout'), '0');
        const values = query.match(/VALUES \?kg \{ ([^}]+) \}/)[1];
        const groups = Array.from(values.matchAll(/<([^>]+)>/g), (match) => match[1]);
        downloadBatches.push(groups);
        if (delayDownloads) await new Promise((resolve) => { releaseDownloads = resolve; });
        if (failDownloads) return route.fulfill({ status: 503, body: 'Fixture failure' });
        rows = [
          ['normal', '42', [['28', 'Main <artifact>'], ['14']]],
          ['zero', '0', [['0'], ['0']]],
          ['geo-one', '8', [['4'], ['4']]],
          ['invalid', '3', [['3']]],
          ['orkg', '25', [['25']]]
        ].flatMap(([id, count, artifacts]) => {
          const kg = fixture.base + '/' + id;
          if (!groups.includes(kg)) return [];
          return [...artifacts.map(([total, title], index) => [kg + '/artifact-' + index, total, title]), [kg, count]].map(([bucket, total, title]) => ({
            kg: fixture.literal(kg), bucket: fixture.literal(bucket),
            total: fixture.literal(total), incomplete: fixture.literal('0'),
            ...(title ? { artifactTitle: fixture.literal(title) } : {})
          }));
        });
        rows.push({ complete: fixture.literal('1') });
      } else if (query.includes('SELECT ?totalBytes')) {
        assert.equal(isMoss, true);
        assert.match(query, /<https:\/\/databus.dbpedia.org\/knowledge-graph-catalog> dcat:byteSize/);
        assert.doesNotMatch(query, /SUM|distribution/);
        if (delayTotal) await new Promise((resolve) => { releaseTotal = resolve; });
        rows = totalValues.map((value) => ({ totalBytes: fixture.literal(value) }));
      } else if (isMoss) {
        assert.match(query, /OPTIONAL \{ \?kgDatabusUri dcat:byteSize \?size/);
        assert.match(query, /FILTER\(STRSTARTS/);
        rows = fixture.moss;
        const kg = query.match(/VALUES \?kgDatabusUri \{ <([^>]+)>/);
        if (kg) rows = rows.filter((row) => row.kgDatabusUri.value === kg[1]);
        if (query.includes('VALUES ?domain')) {
          const domain = query.match(/VALUES \?domain \{ ("(?:[^"\\]|\\.)*") \}/);
          assert.ok(domain, 'Related query must bind a domain literal');
          assert.match(query, /^\s*\?kgDatabusUri dcterms:subject \?domain \./m);
          const value = JSON.parse(domain[1]);
          rows = rows.filter((row) => row.domain?.value === value);
          relatedResponses.push({ domain: value, ids: rows.map((row) => row.kgDatabusUri.value) });
          if (delayRelated) await new Promise((resolve) => { releaseRelated = resolve; });
        }
      } else if (query.includes('updatedKGs')) {
        rows = [{ updatedKGs: fixture.literal('2') }];
      } else {
        rows = fixture.databus;
      }
      return route.fulfill({ json: { results: { bindings: rows } } });
    }
    if (url.origin === baseUrl) return route.continue();
    if (url.pathname.endsWith('/d3.min.js')) return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(d3Path, 'utf8') });
    // No third-party network traffic during tests (fonts, logo).
    return route.fulfill({ body: '', status: 200 });
  };
  await page.route('**/*', routeFixture);

  await t.test('homepage loading, total, rankings, aggregate exclusion and visualization', async () => {
    delayTotal = true;
    await page.goto(baseUrl);
    await eventually(page, () => document.querySelector('#statGraphs').textContent === '9');
    assert.equal(await page.locator('#statTotalSize').textContent(), 'Loading…');
    await eventually(page, () => document.querySelectorAll('#graph circle').length > 0);
    assert.equal(await page.evaluate(() => window.d3.version), '7.8.5', 'Test D3 must match production');
    while (!releaseTotal) await new Promise((resolve) => setTimeout(resolve, 10));
    releaseTotal(); delayTotal = false;
    await eventually(page, () => document.querySelector('#statTotalSize').textContent === '2.5 GB');
    assert.deepEqual(await page.locator('#largest-list .kg-list-meta-item:nth-child(2) > :last-child').allTextContents(), ['2.5 GB', '1.0 KB', '0 B']);
    assert.deepEqual(await page.locator('#largest-list a').allTextContents(), ['Normal <KG>', 'small', 'zero']);
    assert.equal(await page.locator('#graph circle').evaluateAll((nodes) => nodes.filter((node) => node.__data__.depth === 2).length), 9);
    const missing = page.locator('#graph circle');
    const index = await page.locator('#graph circle').evaluateAll((nodes) => nodes.findIndex((node) => node.__data__.data.id === 'missing'));
    await missing.nth(index).dispatchEvent('mouseenter');
    assert.match(await page.locator('#tooltip').textContent(), /Unknown KG size/);
    await missing.nth(index).dispatchEvent('click');
    assert.equal(await page.locator('#pTriples').textContent(), 'Unknown');
    assert.equal(await page.locator('#pProfile').getAttribute('href'), 'kg.html?id=missing');
  });

  await t.test('domain names sit in a readable legend and the chart stays inside the card', async () => {
    for (const width of [1280, 768, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(baseUrl);
      await eventually(page, () => document.querySelectorAll('#domain-legend li').length === 3);
      await eventually(page, () => document.querySelectorAll('#graph circle').length > 0);
      if (width === 1280) {
        assert.equal(await page.locator('text.node-label').evaluateAll((nodes) =>
          nodes.filter((node) => getComputedStyle(node).display !== 'none').length), 0,
        'No text is drawn over the bubbles at the root view');
        assert.deepEqual(await page.locator('#domain-legend .domain-label').allTextContents(),
          ['Cross-domain\u00a06 KGs', 'Geography & Environment\u00a02 KGs', 'Domain not specified\u00a01 KG']);
        assert.deepEqual(await page.locator('#domain-legend .domain-swatch').evaluateAll((nodes) =>
          nodes.map((node) => getComputedStyle(node).backgroundColor)),
        ['rgb(45, 75, 143)', 'rgb(15, 143, 166)', 'rgb(45, 75, 143)']);
        assert.equal(await page.locator('#domain-legend .domain-count').first().evaluate((count) =>
          getComputedStyle(count).whiteSpace), 'nowrap', 'A count never leaves its name');
      }
      const geometry = await page.evaluate(() => {
        const card = document.querySelector('.graph-card').getBoundingClientRect();
        const hint = document.querySelector('.viz-note').getBoundingClientRect();
        const circles = [...document.querySelectorAll('#graph circle')].map((circle) => circle.getBoundingClientRect());
        const outside = circles.filter((circle) => circle.left < card.left - 1 || circle.right > card.right + 1 ||
          circle.top < card.top - 1 || circle.bottom > card.bottom + 1).length;
        const onHint = circles.filter((circle) => circle.left < hint.right && hint.left < circle.right &&
          circle.top < hint.bottom && hint.top < circle.bottom).length;
        return { outside, onHint, hintHeight: hint.height, circles: circles.length };
      });
      assert.ok(geometry.hintHeight > 0, 'The hint text stays visible at ' + width);
      assert.ok(geometry.circles > 1);
      assert.equal(geometry.outside, 0, 'Every bubble stays inside the card at ' + width);
      assert.equal(geometry.onHint, 0, 'No bubble covers the hint text at ' + width);
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(baseUrl);
    await eventually(page, () => document.querySelectorAll('#graph circle').length > 0);
    await page.locator('#graph circle').evaluateAll((nodes) =>
      nodes.find((node) => node.__data__.depth === 1).dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await eventually(page, () => [...document.querySelectorAll('text.node-label')]
      .some((node) => getComputedStyle(node).display !== 'none'));
    const visible = await page.locator('text.node-label').evaluateAll((nodes) => nodes
      .filter((node) => getComputedStyle(node).display !== 'none')
      .map((node) => ({ depth: node.__data__.depth, text: node.textContent })));
    assert.ok(visible.every((label) => label.depth === 2), 'Zoomed views label knowledge graphs only');
    assert.deepEqual(visible.map((label) => label.text).sort(),
      ['Normal <KG>', 'conflict', 'invalid', 'missing', 'small', 'zero']);
  });

  await t.test('homepage lists share one count request and handle loading, zero and failure', async () => {
    const previous = downloadBatches.length;
    delayDownloads = true;
    await page.reload();
    const normal = '[data-download-kg="' + fixture.base + '/normal"] > span';
    const value = (list, id) => page.locator('#' + list + ' [data-download-kg="' + fixture.base + '/' + id + '"] > span');
    await page.locator(normal).first().waitFor();
    assert.deepEqual(await page.locator(normal).allTextContents(), ['Loading…', 'Loading…']);
    for (const list of ['recently-added-list', 'largest-list', 'latest-list']) {
      const indicators = page.locator('#' + list + ' [data-download-kg]');
      assert.ok(await indicators.count());
      assert.equal(await page.locator('#' + list).getByRole('group', { name: 'Databus file download requests' }).count(), await indicators.count());
      assert.ok((await indicators.allTextContents()).every((text) => text === 'Loading…'));
    }
    while (!releaseDownloads) await new Promise((resolve) => setTimeout(resolve, 10));
    releaseDownloads();
    delayDownloads = false;
    await eventually(page, (selector) => document.querySelector(selector)?.textContent === '42', normal);
    assert.deepEqual(await page.locator(normal).allTextContents(), ['42', '42']);
    assert.equal(await value('recently-added-list', 'orkg').textContent(), '25');
    assert.equal(await value('largest-list', 'zero').textContent(), '0');
    assert.equal(await value('largest-list', 'small').textContent(), 'Unavailable');
    const updated = await page.evaluate((date) => 'Updated ' + window.KGUtils.formatRelative(date), fixture.databus[0].lastModified.value);
    for (const [list, id, fields] of [
      ['largest-list', 'normal', ['Cross-domain', '2.5 GB', '42']],
      ['latest-list', 'normal', ['Cross-domain', updated, '42']],
      ['recently-added-list', 'orkg', [/^Added /, '25']]
    ]) {
      const metadata = page.locator('#' + list + ' .kg-list-meta').filter({ has: page.locator('[data-download-kg$="/' + id + '"]') });
      const actual = await metadata.locator('.kg-list-meta-item > :last-child').allTextContents();
      assert.deepEqual(await metadata.locator('.kg-list-meta-item > [aria-hidden="true"]').allTextContents(),
        Array(fields.length - 1).fill('·'));
      assert.equal(actual.length, fields.length);
      fields.forEach((field, i) => {
        if (field instanceof RegExp) assert.match(actual[i], field);
        else assert.equal(actual[i], field);
      });
      assert.ok(await metadata.evaluate((row) => {
        const name = row.previousElementSibling.getBoundingClientRect();
        const bounds = row.getBoundingClientRect();
        const color = getComputedStyle(row).color;
        const icon = row.querySelector('svg');
        return Math.abs(bounds.left - name.left) < 1 && bounds.top >= name.top &&
          [...row.children].every((field) => getComputedStyle(field).color === color) &&
          getComputedStyle(icon.querySelector('path')).stroke === color;
      }), 'Metadata sits below the name and uses one text and icon color');
    }
    const visibleGroups = await page.locator('[data-download-kg]').evaluateAll((nodes) =>
      [...new Set(nodes.map((node) => node.dataset.downloadKg))]);
    assert.deepEqual(downloadBatches.slice(previous), [visibleGroups]);
    assert.equal(await page.getByText('About Databus file download requests').count(), 0);
    const indicator = page.locator('#recently-added-list').getByRole('group', { name: 'Databus file download requests' }).first();
    const tooltip = page.getByRole('tooltip').filter({ hasText: 'Counts Databus file redirects' });
    await indicator.hover();
    assert.ok(await tooltip.isVisible());
    await indicator.focus();
    assert.equal(await indicator.getAttribute('aria-describedby'), 'download-tooltip');
    assert.ok(await tooltip.isVisible());
    await page.keyboard.press('Escape');
    assert.equal(await tooltip.isVisible(), false);
    assert.ok(await indicator.evaluate((el) => el === document.activeElement));

    failDownloads = true;
    await page.reload();
    await eventually(page, (selector) => document.querySelector(selector)?.textContent === 'Unavailable', normal);
    assert.deepEqual(await page.locator('#largest-list a').allTextContents(), ['Normal <KG>', 'small', 'zero']);
    assert.equal(await value('recently-added-list', 'orkg').textContent(), 'Unavailable');
    assert.deepEqual(await page.locator(normal).allTextContents(), ['Unavailable', 'Unavailable']);
    failDownloads = false;
  });

  await t.test('tooltip keyboard open, screen reader description, Escape and touch', async () => {
    const summary = page.getByLabel('About Total Data Volume');
    await summary.focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('.volume-help').getAttribute('open'), '');
    assert.equal(await page.locator('#volume-description').isVisible(), true);
    assert.equal(await summary.getAttribute('aria-describedby'), 'volume-description');
    assert.equal(await page.locator('#volume-description').textContent(), 'Combined file size of the latest registered version of each artifact across all cataloged Knowledge Graphs. Download availability is not guaranteed.');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#volume-description').isVisible(), false);
    await summary.click();
    assert.equal(await page.locator('#volume-description').isVisible(), true);
    await summary.click();
  });

  await t.test('homepage total zero, absent, invalid, conflicting and duplicate values', async () => {
    for (const [values, expected] of [
      [['0'], '0 B'], [[], 'Unavailable'], [['bad'], 'Unavailable'], [['-1'], 'Unavailable'],
      [['100', '200'], 'Unavailable'], [['0', '100'], 'Unavailable'], [['1000', '1000.00'], '1.0 KB']
    ]) {
      totalValues = values;
      await page.reload();
      await eventually(page, (expected) => document.querySelector('#statTotalSize').textContent === expected, expected);
    }
  });

  await t.test('size sorting, domain navigation, profile links and direct reload', async () => {
    await page.locator('a[href="catalog.html?sort=size"]').first().click();
    await eventually(page, () => document.querySelectorAll('.kg-card').length === 9);
    assert.equal(await page.locator('#sort').inputValue(), 'size');
    assert.deepEqual((await page.locator('.kg-card strong').allTextContents()).slice(0, 3), ['2.5 GB', '1.0 KB', '0 B']);
    assert.deepEqual((await page.locator('.kg-card strong').allTextContents()).slice(3), ['Unknown', 'Unknown', 'Unknown', 'Unknown', 'Unknown', 'Unknown']);
    await page.goto(baseUrl + '/catalog.html?domain=Cross-domain&sort=size');
    await eventually(page, () => document.querySelectorAll('.kg-card').length === 6);
    await page.locator('.kg-card').filter({ hasText: 'Normal <KG>' }).getByText('Open profile').click();
    await eventually(page, () => document.querySelector('#kg-root h1')?.textContent === 'Normal <KG>');
    assert.match(await page.locator('.kv').textContent(), /2\.5 GB/);
    await eventually(page, () => document.querySelectorAll('#kg-root aside .list-item').length === 5);
    assert.deepEqual(await page.locator('#kg-root aside .value').allTextContents(), ['1.0 KB', '0 B', 'Unknown', 'Unknown', 'Unknown']);
    await page.reload();
    await eventually(page, () => document.querySelector('#kg-root h1')?.textContent === 'Normal <KG>');
    assert.match(await page.locator('.kv').textContent(), /2\.5 GB/);
  });

  await t.test('profile counts match the homepage and related graphs preserve the open, focused explanation', async () => {
    await page.goto(baseUrl);
    const row = page.locator('#largest-list li').filter({ hasText: 'Normal <KG>' });
    const homeCount = row.locator('[data-download-kg] > span');
    await eventually(page, () => document.querySelector('#largest-list [data-download-kg$="/normal"] > span')?.textContent === '42');
    const total = await homeCount.textContent();
    const previous = downloadBatches.length;
    delayDownloads = true;
    releaseDownloads = undefined;
    delayRelated = true;
    await row.getByRole('link', {name: 'Normal <KG>'}).click();
    const count = page.locator('#profile-download-count');
    await count.waitFor();
    assert.equal(await count.evaluate((el) => el.previousElementSibling.textContent), 'Total file downloads:');
    assert.equal(await count.textContent(), 'Loading…');
    while (!releaseDownloads) await new Promise((resolve) => setTimeout(resolve, 10));
    releaseDownloads();
    delayDownloads = false;
    const expected = total + '\nMost downloaded artifact: Main <artifact> (28 requests)';
    await eventually(page, (text) => document.querySelector('#profile-download-count')?.innerText === text, expected);
    while (!releaseRelated) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(await page.getByText('About Databus file download requests').count(), 0);
    const indicator = page.getByRole('group', { name: 'Total file downloads' });
    await indicator.focus();
    const explanation = page.getByRole('tooltip').filter({ hasText: 'Counts Databus file redirects' });
    assert.equal(await indicator.getAttribute('aria-describedby'), 'download-tooltip');
    assert.ok(await explanation.isVisible());
    releaseRelated();
    delayRelated = false;
    await eventually(page, () => document.querySelectorAll('#kg-root aside .list-item').length === 5);
    assert.equal(await count.innerText(), expected);
    assert.deepEqual(downloadBatches.slice(previous), [[fixture.base + '/normal']]);
    assert.ok(await explanation.isVisible(), 'Updating related graphs must leave the explanation open');
    assert.ok(await indicator.evaluate((el) => el === document.activeElement), 'Keyboard focus must stay on the indicator');
    await page.reload();
    await eventually(page, (text) => document.querySelector('#profile-download-count')?.innerText === text, expected);
    assert.deepEqual(downloadBatches.slice(previous), [[fixture.base + '/normal'], [fixture.base + '/normal']]);
  });

  await t.test('profile omits the artifact leader on a tie, single artifact, zero or unavailable total', async () => {
    for (const [id, expected] of [['geo-one', '8'], ['invalid', '3'], ['zero', '0'], ['missing', 'Unavailable']]) {
      await page.goto(baseUrl + '/kg.html?id=' + id);
      await eventually(page, (text) => document.querySelector('#profile-download-count')?.textContent === text, expected);
    }
    failDownloads = true;
    await page.goto(baseUrl + '/kg.html?id=normal');
    await eventually(page, () => document.querySelector('#profile-download-count')?.textContent === 'Unavailable');
    assert.equal(await page.locator('#kg-root h1').textContent(), 'Normal <KG>');
    failDownloads = false;

    const previous = downloadBatches.length;
    await page.goto(baseUrl + '/kg.html?id=does-not-exist');
    await eventually(page, () => document.querySelector('#kg-root h1')?.textContent === 'Knowledge graph not found');
    assert.equal(await page.locator('#profile-download-count').count(), 0);
    assert.equal(downloadBatches.length, previous);
  });

  await t.test('profiles retain unrelated metadata with unknown sizes; unknown ID', async () => {
    for (const [id, expected] of [['zero', '0 B'], ['missing', 'Unknown'], ['conflict', 'Unknown'], ['invalid', 'Unknown'], ['no-moss', 'Unknown']]) {
      await page.goto(baseUrl + '/kg.html?id=' + id);
      await eventually(page, (id) => document.querySelector('#kg-root h1')?.textContent === id, id);
      assert.match(await page.locator('.kv').textContent(), new RegExp(expected));
      assert.match(await page.locator('#kg-root').textContent(), /Metadata remains visible/);
    }
    for (const id of ['constructor', 'toString', '__proto__', 'proto', 'does-not-exist']) {
      await page.goto(baseUrl + '/kg.html?id=' + encodeURIComponent(id));
      await eventually(page, () => document.querySelector('#kg-root h1')?.textContent === 'Knowledge graph not found');
      assert.equal(await page.locator('#kg-root .kv').count(), 0, id + ' must not resolve to a profile');
    }
    await page.goto(baseUrl + '/kg.html?id=normal');
    await eventually(page, () => document.querySelector('#kg-root h1')?.textContent === 'Normal <KG>');
    assert.match(await page.locator('.kv').textContent(), /2\.5 GB/);
  });

  await t.test('default-off monitoring makes no requests and leaves the profile usable', async () => {
    const previous = queries.length;
    await page.goto(baseUrl + '/kg.html?id=normal', { waitUntil: 'networkidle' });
    assert.equal(await page.locator('#kg-root h1').textContent(), 'Normal <KG>');
    assert.deepEqual(await page.locator('.kv > div:nth-child(odd)').allTextContents(),
      ['KG size', 'Total file downloads:', 'Last update', 'License', 'Maintainer(s)', 'Databus KG download']);
    assert.match(await page.locator('.kv').textContent(), /2\.5 GB/);
    assert.match(await page.locator('#profile-download-count').textContent(), /^42Most downloaded artifact:/);
    assert.equal(await page.locator('.databus-download-label + div a').getAttribute('href'), fixture.base + '/normal');
    assert.equal(await page.locator('[id^="monitoring-tooltip-"]').count(), 0);
    assert.equal(queries.slice(previous).filter(({ query }) => isMonitoringQuery(query)).length, 0);
    assert.equal(await page.evaluate(() => performance.getEntriesByType('resource')
      .some(({ name }) => name.endsWith('/distribution-monitoring.js'))), false);
  });

  monitoringEnabled = true;
  await t.test('enabled profile monitoring shows full and partial coverage and preserves an earlier checksum match', async () => {
    const profileUrl = baseUrl + '/kg.html?id=normal';
    const access = page.locator('#profile-monitoring-access');
    const integrity = page.locator('#profile-monitoring-integrity');
    const download = page.locator('.kv a[href="' + fixture.base + '/normal"]');
    try {
      monitoringState = 'all-pass';
      delayMonitoring = true;
      await page.goto(profileUrl, { waitUntil: 'domcontentloaded' });
      await eventually(page, () => document.querySelector('#profile-monitoring-access')?.textContent === 'Loading…');
      assert.equal(await integrity.textContent(), 'Loading…');
      assert.equal(await download.getAttribute('href'), fixture.base + '/normal');
      while (!releaseMonitoring) await new Promise((resolve) => setTimeout(resolve, 10));
      delayMonitoring = false;
      releaseMonitoring();
      await eventually(page, () => document.querySelector('#profile-monitoring-integrity')?.textContent.includes('All files passed'));
      assert.equal(await access.locator('.monitoring-status--success').innerText(), 'All files passed ⓘ');
      assert.equal(await access.locator('.monitoring-date').innerText(), '4 Dec 2026');
      assert.equal(await integrity.locator('.monitoring-date').innerText(), '5 Dec 2026');
      assert.match(await page.locator('#monitoring-tooltip-access').textContent(), /3 of 3 files checked.*3 readable/);
      assert.match(await page.locator('#monitoring-tooltip-integrity').textContent(), /3 of 3 files checked.*3 matched/);
      assert.doesNotMatch(await page.locator('#monitoring-tooltip-integrity').textContent(), /earlier checksum/);

      monitoringState = 'mixed';
      for (const width of [1280, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(profileUrl);
        await eventually(page, () => document.querySelector('#profile-monitoring-integrity')?.textContent.includes('Some checks unsuccessful'));
        assert.deepEqual(await page.locator('.kv > div:nth-child(odd)').allTextContents(), [
          'KG size', 'Total file downloads:', 'Last update', 'License', 'Maintainer(s)',
          'Databus KG download', 'Access checks', 'Integrity checks'
        ]);
        assert.equal(await access.locator('.monitoring-status--partial').innerText(), 'Partial coverage ⓘ');
        assert.equal(await access.locator('.monitoring-date').innerText(), '4–5 Dec 2026');
        assert.equal(await integrity.locator('.monitoring-status--failure').innerText(), 'Some checks unsuccessful ⓘ');
        assert.equal(await integrity.locator('.monitoring-date').innerText(), '5 Dec 2026');
        for (const row of [access, integrity]) {
          assert.equal(await row.locator('.monitoring-status').evaluate((status) => {
            const style = getComputedStyle(status);
            const components = style.color.match(/\d+/g).map((part) => {
              const sRgb = Number(part) / 255;
              return sRgb <= 0.04045 ? sRgb / 12.92 : ((sRgb + 0.055) / 1.055) ** 2.4;
            });
            const luminance = 0.2126 * components[0] + 0.7152 * components[1] + 0.0722 * components[2];
            return style.fontWeight === '400' && 1.05 / (luminance + 0.05) >= 4.5;
          }), true);
          assert.equal(await row.locator('.monitoring-info').getAttribute('aria-hidden'), 'true');
        }
        if (width === 1280) {
          assert.ok(await access.evaluate((row) =>
            row.querySelector('.monitoring-status').getBoundingClientRect().top ===
            row.querySelector('.monitoring-date').getBoundingClientRect().top));
        }
        const accessTip = page.locator('#monitoring-tooltip-access');
        const integrityTip = page.locator('#monitoring-tooltip-integrity');
        assert.equal(await accessTip.isVisible(), false);
        assert.equal(await integrityTip.isVisible(), false);
        await access.locator('[aria-describedby]').hover();
        assert.ok(await accessTip.isVisible());
        assert.match(await accessTip.innerText(), /2 of 3 files checked.*2 readable.*1 unchecked/);
        assert.match(await accessTip.innerText(), /Checked 4–5 Dec 2026 UTC/);
        await access.locator('[aria-describedby]').focus();
        await page.keyboard.press('Tab');
        assert.ok(await integrity.getByRole('group', { name: /Integrity checks/ }).evaluate((node) =>
          node === document.activeElement));
        assert.equal(await accessTip.isVisible(), false);
        assert.ok(await integrityTip.isVisible());
        assert.match(await integrityTip.innerText(), /2 of 3 files checked.*1 matched.*1 timed out.*1 unchecked/);
        assert.match(await integrityTip.innerText(), /1 earlier checksum match \(1 Dec 2026 UTC\)/);
        await page.keyboard.press('Escape');
        assert.equal(await integrityTip.isVisible(), false);
        assert.ok(await integrity.locator('[aria-describedby]').evaluate((node) => node === document.activeElement));
        await page.locator('#kg-root h1').click();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        assert.equal(await integrity.evaluate((element) => {
          const label = element.previousElementSibling;
          return element.getBoundingClientRect().top > label.getBoundingClientRect().top;
        }), width === 320);
        assert.equal(await download.getAttribute('href'), fixture.base + '/normal');
        if (width === 320) {
          const labelPadding = await download.evaluate((link) =>
            parseFloat(getComputedStyle(link.parentElement.previousElementSibling).paddingInlineEnd));
          assert.ok(labelPadding >= 8);
        }
        if (process.env.SCREENSHOT_DIR) {
          await page.locator('article.card.detail').screenshot({
            path: path.join(process.env.SCREENSHOT_DIR, 'monitoring-' + (width === 1280 ? 'desktop' : 'narrow') + '.png'),
            style: '.site-header { visibility: hidden; }'
          });
        }
      }

      const touch = await browser.newContext({ viewport: { width: 375, height: 900 }, hasTouch: true, isMobile: true });
      try {
        await touch.route('**/*', routeFixture);
        const touchPage = await touch.newPage();
        await touchPage.goto(profileUrl);
        for (const mode of ['access', 'integrity']) {
          const trigger = touchPage.locator('#profile-monitoring-' + mode + ' [aria-describedby]');
          const tooltip = touchPage.locator('#monitoring-tooltip-' + mode);
          await trigger.tap();
          assert.ok(await tooltip.isVisible());
          const bounds = await tooltip.boundingBox();
          const target = await trigger.boundingBox();
          assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 375);
          assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 900);
          assert.ok(bounds.y + bounds.height <= target.y + 1 || bounds.y >= target.y + target.height - 1);
        }
        if (process.env.SCREENSHOT_DIR) {
          await touchPage.screenshot({
            path: path.join(process.env.SCREENSHOT_DIR, 'monitoring-touch-tooltip.png'),
            style: '.site-header { visibility: hidden; }'
          });
        }
        await touchPage.getByRole('heading', { name: 'Related graphs' }).tap();
        assert.equal(await touchPage.locator('#monitoring-tooltip-integrity').isVisible(), false);
      } finally {
        await touch.close();
      }
    } finally {
      monitoringState = 'missing';
      delayMonitoring = false;
      releaseMonitoring?.();
      await page.setViewportSize({ width: 1280, height: 720 });
    }
  });

  await t.test('keyboard scrolls the monitoring tooltip in a short viewport', async () => {
    try {
      monitoringState = 'mixed';
      await page.setViewportSize({ width: 320, height: 180 });
      await page.goto(baseUrl + '/kg.html?id=normal');
      const trigger = page.locator('#profile-monitoring-integrity [aria-describedby]');
      await trigger.evaluate((element) => element.scrollIntoView({ block: 'center' }));
      await trigger.focus();
      const tooltip = page.locator('#monitoring-tooltip-integrity');
      assert.equal(await tooltip.isVisible(), true);
      assert.equal(await tooltip.evaluate((element) => element.scrollTop), 0);
      const viewportScroll = await page.evaluate(() => window.scrollY);
      await page.keyboard.press('End');
      await eventually(page, () => {
        const element = document.getElementById('monitoring-tooltip-integrity');
        return element.scrollTop > 0 && element.scrollHeight - element.clientHeight - element.scrollTop <= 1;
      });
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.ok(await tooltip.evaluate((element) => element.scrollTop > 0));
      assert.equal(await page.evaluate(() => window.scrollY), viewportScroll);
      assert.ok(await trigger.evaluate((element) => element === document.activeElement));
      await page.keyboard.press('Home');
      assert.equal(await tooltip.evaluate((element) => element.scrollTop), 0);
      await page.keyboard.press('Escape');
      assert.equal(await tooltip.isVisible(), false);
    } finally {
      monitoringState = 'missing';
      await page.setViewportSize({ width: 1280, height: 720 });
    }
  });

  await t.test('profile distinguishes missing observations, empty inventory, and monitoring endpoint failures', async () => {
    try {
      for (const [state, expected, coverage] of [
        ['missing', 'No checks recorded', /0 of 3 files checked.*3 unchecked/],
        ['empty', 'No registered files', null],
        ['databus-failure', 'Monitoring unavailable', null],
        ['moss-failure', 'Monitoring unavailable', /0 of 3 files checked.*3 unavailable/]
      ]) {
        monitoringState = state;
        await page.goto(baseUrl + '/kg.html?id=normal');
        await eventually(page, (message) => ['access', 'integrity'].every((mode) =>
          document.querySelector('#profile-monitoring-' + mode)?.textContent.startsWith(message)), expected);
        for (const mode of ['access', 'integrity']) {
          const text = await page.locator('#profile-monitoring-' + mode + ' .monitoring-status--neutral').innerText();
          assert.equal(text, expected + ' ⓘ');
          const tooltip = page.locator('#monitoring-tooltip-' + mode);
          if (coverage) assert.match(await tooltip.textContent(), coverage);
          else assert.doesNotMatch(await tooltip.textContent(), /files checked/);
          assert.equal(await tooltip.isVisible(), false);
          assert.doesNotMatch(text, /All files passed/);
        }
        assert.match(await page.locator('#kg-root').textContent(), /Metadata remains visible/);
        assert.equal(await page.locator('.kv a[href="' + fixture.base + '/normal"]').count(), 1);
      }
    } finally {
      monitoringState = 'missing';
    }
  });

  monitoringEnabled = false;
  await t.test('related KG queries and results respect each selected domain', async () => {
    for (const [id, domain, expected] of [
      ['normal', 'Cross-domain', ['small', 'zero', 'missing', 'conflict', 'invalid']],
      ['geo-one', 'Geography & Environment', ['geo-two']],
      ['geo-two', 'Geography & Environment', ['geo-one']]
    ]) {
      const previous = relatedResponses.length;
      await page.goto(baseUrl + '/kg.html?id=' + id);
      await eventually(page, (count) => document.querySelectorAll('#kg-root aside .list-item').length === count, expected.length);
      assert.deepEqual(await page.locator('#kg-root aside .name').allTextContents(), expected);
      const response = relatedResponses[previous];
      assert.equal(response.domain, domain);
      assert.ok(response.ids.includes(fixture.base + '/' + id));
      for (const uri of response.ids) {
        assert.ok(fixture.moss.some((row) => row.kgDatabusUri.value === uri && row.domain?.value === domain));
      }
    }
  });

  await t.test('endpoint failures preserve metadata and show unavailable or unknown sizes', async () => {
    failMoss = true;
    await page.goto(baseUrl);
    await eventually(page, () => document.querySelector('#statTotalSize').textContent === 'Unavailable');
    await eventually(page, () => document.querySelector('#statGraphs').textContent === '9');
    assert.match(await page.locator('#largest-list').textContent(), /No known KG sizes/);
    await page.goto(baseUrl + '/catalog.html?sort=size');
    await eventually(page, () => document.querySelectorAll('.kg-card').length === 9);
    assert.equal((await page.locator('.kg-card strong').allTextContents()).every((text) => text === 'Unknown'), true);
    await page.goto(baseUrl + '/kg.html?id=normal');
    await eventually(page, () => document.querySelector('#kg-root h1')?.textContent === 'Normal <KG>');
    assert.match(await page.locator('.kv').textContent(), /Unknown/);
    assert.match(await page.locator('#kg-root').textContent(), /Metadata remains visible/);
    failDatabus = true;
    await page.reload();
    await eventually(page, () => document.querySelector('#kg-root h1')?.textContent === 'Profile unavailable');
    failMoss = false;
    await page.reload();
    await eventually(page, () => document.querySelector('#kg-root h1')?.textContent === 'Normal');
    assert.match(await page.locator('.kv').textContent(), /2\.5 GB/);
    failDatabus = false;
  });

  await t.test('desktop and narrow screen layout, navigation and touch tooltip', async () => {
    for (const width of [1280, 375, 320]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of ['/', '/catalog.html?sort=size', '/kg.html?id=missing']) {
        await page.goto(baseUrl + path);
        await eventually(page, () => !document.body.textContent.includes('Loading'));
        if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCREENSHOT_DIR + '/' + width + '-' + (path.includes('kg.html') ? 'profile' : path.includes('catalog.html') ? 'catalog' : 'home') + '.png', fullPage: true });
        const overflow = await page.evaluate(() => Array.from(document.querySelectorAll('body *')).filter((el) => el.getBoundingClientRect().right > innerWidth + 1).map((el) => el.tagName + '.' + el.className).slice(0, 12));
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, path + ' at ' + width + ': ' + overflow.join(', '));
        const navLink = path.includes('catalog.html') ? page.locator('.brand') : page.locator('footer a[href="catalog.html"]');
        assert.equal(await navLink.isVisible(), true, 'Navigation link on ' + path + ' at ' + width);
        await navLink.click();
        await page.waitForURL(baseUrl + (path.includes('catalog.html') ? '/index.html' : '/catalog.html'));
      }
    }
    const touch = await browser.newContext({ viewport: { width: 375, height: 900 }, hasTouch: true, isMobile: true });
    await touch.route('**/*', (route) => route.fulfill({ status: 200, body: '' }));
    // Check native touch interaction without scripts or endpoint requests.
    const touchPage = await touch.newPage();
    await touchPage.setContent(fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<script[\s\S]*?<\/script>/g, ''));
    await touchPage.addStyleTag({ content: fs.readFileSync(path.join(root, 'assets/css/styles.css'), 'utf8') });
    await touchPage.getByLabel('About Total Data Volume').tap();
    assert.equal(await touchPage.locator('#volume-description').isVisible(), true);
    const box = await touchPage.locator('#volume-description').boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 375);
    await touch.close();
  });
  assert.deepEqual(errors, [], 'No browser JavaScript exceptions');
  assert.equal(queries.some(({ query }) => /SUM\(\?size\)/.test(query)), false);
});
