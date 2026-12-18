const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const output = path.join(__dirname, 'screenshots');
fs.mkdirSync(output, { recursive: true });
const result = spawnSync(process.execPath, ['--test', path.join(__dirname, 'browser.test.cjs')], {
  stdio: 'inherit',
  cwd: path.resolve(__dirname, '..'),
  env: { ...process.env, SCREENSHOT_DIR: output }
});
if (result.error) {
  console.error(result.error.message);
  process.exitCode = 1;
} else {
  process.exitCode = result.status ?? 1;
}
