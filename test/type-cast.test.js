import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// Keep both intentional casts alongside the patterns that prompted this rule.
const fixture = `export const targets = /** @type {const} */ (['standard', 'coreone']);
const raw = /** @type {unknown} */ (JSON.parse(text));
const printers = checked.map(el => /** @type {PrinterTarget} */ (el.value));
const firmware = /** @type {FirmwareType} */ (el.value);
const pending = { converted: /** @type {ConvertedProfile | undefined} */ (undefined) };
const preview = /** @type {PrinterTarget} */ (printers[0]);
const selected = /** @type {PrinterTarget} */ (targetPrinters[0]);
const label = /** @type {Profile} */ (raw).name;
const item = /** @type {Profile[]} */ (raw)[0];
const call = /** @type {Function} */ (fn)();
const sum = /** @type {number} */ (raw) + 1;
const choice = /** @type {boolean} */ (flag) ? a : b;
if /** @type {boolean} */ (flag) {}
while /** @type {boolean} */ (flag) break;
switch /** @type {string} */ (name) {}
const arrow = /** @type {Function} */ (x) => x;
`;

test('cast warnings remain advisory and --update-all leaves the input intact', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'jsdoc-casts-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'converter.js');
  await writeFile(file, fixture);

  const args = ['scan', '--filter', '^no-jsdoc-type-cast$'];
  const output = execFileSync('ast-grep', [...args, '--json=compact', '--include-metadata', file], { encoding: 'utf8' });
  const findings = JSON.parse(output);
  assert.deepEqual(findings.map(hit => hit.range.start.line), [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  for (const hit of findings) {
    assert.equal(hit.severity, 'warning');
    assert.match(hit.message, /JSDoc cast/);
    assert.match(hit.note, /Pick the first case/);
    assert.match(hit.note, /guardedArrayIncludes/);
    assert.equal(hit.metadata.applyMode, 'judgment');
    assert.equal(String(hit.metadata.autofixable), 'false');
    assert.equal(String(hit.metadata.cheapModelSafe), 'false');
    assert.equal(hit.metadata.gate, 'tsc --noEmit');
    assert.equal(hit.replacement, undefined);
  }

  for (const pass of [1, 2]) {
    execFileSync('ast-grep', [...args, '--update-all', file], { stdio: 'pipe' });
    assert.equal(await readFile(file, 'utf8'), fixture, `update pass ${pass}`);
  }
});
