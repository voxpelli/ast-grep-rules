import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { test } from 'node:test';

// Keep all three baselines immutable. Totals guard against empty checkouts,
// accidental new exclusions and changes in TypeScript's JSDoc attachment.
const revisions = [
  { ref: 'be132d1f8ec4946f86ed01462034952702658d8b', files: 4, casts: 29, warnings: 26 },
  { ref: '7d9b464000a137127a2a06872d4c30ae842d6e58', files: 8, casts: 23, warnings: 22 },
  { ref: '7e526e043018d347dfbcfef67948a13ddb8e4981', files: 10, casts: 3, warnings: 0 },
];

function inventory (ts, path, source) {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  assert.equal(file.parseDiagnostics.length, 0, path);
  const casts = [];
  function visit (node) {
    if (ts.isParenthesizedExpression(node)) {
      const tag = ts.getJSDocTypeTag(node);
      const type = tag?.typeExpression?.type;
      if (type && tag.parent.parent === node) {
        const { line, character } = file.getLineAndCharacterOfPosition(tag.parent.getStart(file));
        casts.push({ path, line: line + 1, column: character + 1, type: type.getText(file) });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return casts;
}

function warningLocations (casts) {
  return casts.filter(item => !['unknown', 'const', 'any'].includes(item.type))
    .map(({ path, line, column }) => `${path}:${line}:${column}`).sort();
}

function scan (bin, directory, target = directory) {
  const json = execFileSync(bin, [
    'scan', '--filter', '^no-jsdoc-type-cast$', '--json=compact', target,
  ], { encoding: 'utf8' });
  return JSON.parse(json).map(hit => {
    assert.equal(hit.ruleId, 'no-jsdoc-type-cast');
    assert.equal(hit.severity, 'warning');
    assert.equal(hit.replacement, undefined);
    const start = hit.range.start;
    return `${relative(directory, hit.file)}:${start.line + 1}:${start.column + 1}`;
  }).sort();
}

const enabled = process.env.GITHUB_ACTIONS === 'true' || process.env.npm_lifecycle_event === 'test:consumer';
test('match TypeScript cast locations across filament-converter revisions', {
  skip: enabled ? false : 'network test, run npm run test:consumer',
}, async t => {
  const tmp = await mkdtemp(join(tmpdir(), 'cast-consumer-'));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: tmp, encoding: 'utf8' });
  git('init', '--quiet');
  git('fetch', '--quiet', '--no-tags', '--depth=1', 'https://github.com/voxpelli/filament-converter.git',
    ...revisions.map(({ ref }) => ref));

  // Use the consumer's exact dependency lock. Never execute the app or its scripts.
  for (const name of ['package.json', 'package-lock.json']) {
    await writeFile(join(tmp, name), git('show', `${revisions.at(-1).ref}:${name}`));
  }
  execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: tmp });
  const ts = createRequire(join(tmp, 'package.json'))('typescript');
  const bins = ['ast-grep', join(tmp, 'node_modules', '.bin', 'ast-grep')];

  // Probe common expression contexts separately from the consumer baselines.
  const examples = [
    'const read = /** @type {Profile} */ (raw).field;',
    'const item = /** @type {Profile[]} */ (raw)[0];',
    'const call = /** @type {Function} */ (fn)();',
    'const sum = /** @type {number} */ (raw) + 1;',
    'const choice = /** @type {boolean} */ (x) ? a : b;',
    'const nested = /** @type {Profile} */ (/** @type {unknown} */ (raw));',
    'const input = /** @type {Profile} */ (raw);',
    'const literal = /** @type {const} */ ([1]);',
    'const result = /** @type {unknown} */ (JSON.parse(text));',
    'const plain = /* @type {Profile} */ (raw);',
    'const arrow = /** @type {Function} */ (x) => x;',
    '/** @type {number} */ const declared = (1);',
    'if /** @type {boolean} */ (flag) {}',
    'while /** @type {boolean} */ (flag) break;',
    'switch /** @type {string} */ (name) {}',
    'const optional = /** @type {Foo} */ (v)?.prop;',
    'const a = [/** @type {Foo} */ (x)];',
    'const b = fn(/** @type {Foo} */ (x));',
    'const c = /** @type {unknown[]} */ (v);',
    'const d = /** @type {unknown | null} */ (v);',
    'const e = /** @type {any} */ (v);',
    'const label = "/** @type {Foo} */ (v)";',
    'const f = /** @type {Foo} */ (v).method();',
    'const g = /** @type {unknown} */ (v).field;',
    'const h = /** @type {unknown} */ (/** @type {Foo} */ (v));',
    'const i = /** @type {Foo} */ (v) ?? fallback;',
    'function readValue() { return /** @type {Foo} */ (v); }',
    'const j = /** @type {Foo} */ (v) && other;',
    'const k = /** @type {Foo} */ (v).field[index];',
    'const l = /** @satisfies {Foo} */ (v);',
    'const m = /** @type {Foo} */ (v) === 0;',
    'const n = /** @type {Foo} */ ((v));',
    'const o = /** @type {Foo} */ (v)?.();',
    'const u = /** @type {unknown} */ (v) || alt;',
    'const z = /** @type {Foo} */ (v) instanceof Bar;',
    'const args = fn /** @type {Foo} */ (v);',
    'if (/** @type {boolean} */ (flag)) {}',
    'const assign = /** @type {Foo} */ (v).name = value;',
    'const plus = /** @type {number} */ (v).count++;',
    'const modify = /** @type {Foo} */ (v).count += 1;',
    'do {} while /** @type {boolean} */ (flag);',
    'const q = /** @type {Foo} */ (raw).field?.[index] ?? null;',
    'const init = /** @type {unknown} */ (v).field ?? alternative;',
    'const arrow2 = /** @type {Function} */ (x, y) => x + y;',
  ].join('\n');
  const probes = join(tmp, 'probes.js');
  await writeFile(probes, examples);
  const probeCasts = inventory(ts, 'probes.js', examples);
  const expectedProbes = warningLocations(probeCasts);
  assert.equal(expectedProbes.length, 27);
  for (const bin of bins) {
    const actual = scan(bin, tmp, probes);
    assert.deepEqual(actual, expectedProbes);
    t.diagnostic(`Matched all ${actual.length} cast warnings in ${examples.split('\n').length} context probes`);
  }

  for (const { ref, files, casts, warnings } of revisions) {
    const directory = join(tmp, ref);
    git('worktree', 'add', '--quiet', '--detach', directory, ref);
    const paths = git('ls-tree', '-r', '-z', '--name-only', ref).split('\0').filter(p => /\.[cm]?js$/.test(p));
    assert.equal(paths.length, files);
    const all = [];
    for (const path of paths) {
      all.push(...inventory(ts, path, await readFile(join(directory, path), 'utf8')));
    }
    const expected = warningLocations(all);
    assert.equal(all.length, casts, ref);
    assert.equal(expected.length, warnings, ref);
    for (const bin of bins) {
      const version = execFileSync(bin, ['--version'], { encoding: 'utf8' }).trim();
      const actual = scan(bin, directory);
      t.diagnostic(`${ref.slice(0, 7)} · TypeScript ${ts.version} · ${version} · ${paths.length} files · ${all.length} casts · ${actual.length} warnings`);
      assert.deepEqual(actual, expected, ref);
    }
  }
});
