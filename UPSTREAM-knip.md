# UPSTREAM-knip

Tracking friction with [knip](https://knip.dev) ([`webpro-nl/knip`](https://github.com/webpro-nl/knip))
— the dependency/unused-file analyzer whose "unused devDependencies" report
flags `@voxpelli/ast-grep-rules` as a false positive whenever a consumer
references the package's rules via an `sgconfig.yml` `ruleDirs` entry rather than
an import.

## Feature Requests

- **No mechanism to load local/custom plugins — a package cannot self-ship a
  knip plugin** (2026-07-29) — knip's `plugins` config key only
  enables/disables/overrides *built-in* plugin ids; there is no
  `knip-plugin-*` auto-discovery and no package-self-registration. The
  [FAQ](https://knip.dev/reference/faq) ("Why doesn't Knip have…?") explicitly
  lists *"Add local/custom plugins"* as a requested, **not-yet-implemented**
  feature. This is the root enabler: if a package could ship a plugin that knip
  auto-loads from `node_modules/<pkg>/knip-plugin.*`, the `ast-grep` plugin below
  (and every other config-file-referenced package) could be supplied by the
  package itself instead of having to land a built-in plugin upstream.
  Ownership: upstream · Workaround: **none** for self-shipping; the only path
  today is a built-in plugin contributed to `webpro-nl/knip` (see Upstream
  Opportunities), or a consumer-side `ignoreDependencies` suppressor (see Notes).

## Bugs

_No entries yet._ — the unused-devDep report on a config-file-referenced package
is **not a knip bug**; it is the expected behaviour for a dependency knip has no
plugin to trace. The fix is a plugin (Upstream Opportunities) or the missing
local-plugin-loading feature (Feature Requests), not a defect in knip itself.

## Upstream Opportunities

- **A built-in `ast-grep` plugin that resolves `sgconfig.yml` `ruleDirs` (and
  `customLanguages.libraryPath`) entries to their `node_modules/<pkg>` package,
  suppressing the unused-devDep false positive** (2026-07-29) — the natural id is
  `ast-grep` (it owns `sgconfig.yml`). Researched against the real plugin API by
  reading the [Writing A Plugin](https://knip.dev/writing-a-plugin) tutorial,
  [Inputs](https://knip.dev/writing-a-plugin/inputs), the
  [Plugins explanation](https://knip.dev/explanations/plugins), and the `eslint`,
  `stylelint`, and `remark` built-in plugin sources in `webpro-nl/knip`. The
  pattern is uniform across those plugins: read a config that references packages
  *by string path, not import*, and return each as `toDependency(...)`. Our case
  is identical in spirit — `sgconfig.yml`'s `ruleDirs` points at
  `node_modules/@voxpelli/ast-grep-rules/rules`.

  **Why generic, not voxpelli-specific.** The plugin resolves *any*
  `node_modules/<scope?name>/` path in `ruleDirs`/`libraryPath` to its package, so
  it serves every ast-grep rule-pack on npm, not just this one. A package that
  vendors its rules (no `node_modules/` in the path) or uses a relative
  `./rules` dir correctly yields no dependency.

  Source: a fresh `ast-grep` plugin in `packages/knip/src/plugins/ast-grep/` ·
  Merge readiness: **contribution-ready sketch below** — needs the repo's
  `pnpm create-plugin --name ast-grep` scaffold (src + fixtures + schema) and a
  real `SgConfig` type · Ownership: us (the PR) / upstream (merge) · Workaround
  until released: consumer-side `ignoreDependencies` (see Notes).

  <details>
  <summary><strong>Drafted upstream PR — NOT FILED.</strong> Sketch; filing needs an explicit go-ahead.</summary>

  ```ts
  // packages/knip/src/plugins/ast-grep/index.ts
  import type { IsPluginEnabled, Plugin, ResolveConfig } from '../../types/config.ts';
  import { type Input, toDependency } from '../../util/input.ts';
  import { hasDependency } from '../../util/plugin.ts';
  import type { SgConfig } from './types.ts';

  // ast-grep CLI distributions + any rule-pack package that ships sgconfig-aware rules
  const title = 'ast-grep';
  const enablers = ['@ast-grep/cli', 'ast-grep', '@voxpelli/ast-grep-rules'];
  const isEnabled: IsPluginEnabled = ({ dependencies }) => hasDependency(dependencies, enablers);

  // sgconfig.yml is project-root by convention; knip searches recursively.
  const config = ['sgconfig.yml', 'sgconfig.{yml,yaml}'];

  // Extract a package name from a path like "node_modules/@voxpelli/ast-grep-rules/rules"
  // or "node_modules/foo/bar". Returns undefined for vendored/local dirs (no node_modules).
  const extractPackageName = (p: string): string | undefined =>
    p.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1];

  const resolveConfig: ResolveConfig<SgConfig> = localConfig => {
    const inputs: Input[] = [];
    // ruleDirs: a list of directories holding rule .yml files
    for (const dir of localConfig.ruleDirs ?? []) {
      const pkg = extractPackageName(dir);
      if (pkg) inputs.push(toDependency(pkg));          // marks it used → suppresses the FP
    }
    // customLanguages: a record whose values may carry a libraryPath into node_modules
    for (const lang of Object.values(localConfig.customLanguages ?? {})) {
      const pkg = extractPackageName(lang.libraryPath ?? '');
      if (pkg) inputs.push(toDependency(pkg));
    }
    return inputs;
  };

  const plugin: Plugin = { title, enablers, isEnabled, config, resolveConfig };
  export default plugin;
  ```

  `types.ts`:

  ```ts
  export interface SgConfig {
    ruleDirs?: string[];
    customLanguages?: Record<string, { libraryPath?: string; extensions?: string[] }>;
    testDirs?: string[];
  }
  ```

  **Edge cases handled:**
  - *Vendored rules* (consumer copies rules into their repo, no `node_modules/`):
    `extractPackageName` returns `undefined`, so no `toDependency` is emitted —
    correct, the package genuinely isn't a dependency then.
  - *Relative `ruleDirs`* like `./rules` → local dir, correctly ignored.
  - *The package's own bundled `sgconfig.yml`* (inside
    `node_modules/@voxpelli/ast-grep-rules`): knip only scans the *consumer*
    workspace's config globs, so the bundled one isn't matched → no self-reference
    loop.
  - `optional: true` is **not** used — the package *is* expected to be listed, so
    a missing one should surface as a config hint (per the FAQ's guidance against
    silencing hints).

  </details>

## Notes

- **Interim consumer workaround (until the built-in plugin is released):** add
  `ignoreDependencies: ["@voxpelli/ast-grep-rules"]` to the consumer's
  `knip.json`/`knip.jsonc`/`package.json#knip`. This is a **suppressor**, not a
  graph fix — it silences the report without proving the package is used. It is
  acceptable as a bridge only; the built-in plugin is the real fix because it
  derives the dependency from the actual `sgconfig.yml` reference. Documented at
  [configuration → ignoreDependencies](https://knip.dev/reference/configuration).
- **This repo's own `@voxpelli/ast-grep-rules` cannot ship the plugin.** knip
  will not load it (see Feature Requests). The README's "Consuming the rules"
  section should, once the built-in `ast-grep` plugin lands in a released knip
  version, note that knip ≥ that version auto-handles the `ruleDirs` reference
  with zero consumer config.
- **The plugin is the `ast-grep` tool's plugin, not this package's.** `sgconfig.yml`
  is ast-grep's project config, so the built-in belongs under the `ast-grep` id
  and resolves rule-packs from *any* publisher. This package is one beneficiary;
  the contribution is generic.
- **Cross-link with `UPSTREAM-ast-grep--cli.md`:** both entries are upstream
  contributions for the same consumer workflow (run `ast-grep scan` over rules from
  this package, then `knip` over the repo). They are independent surfaces
  (ast-grep match-tree / knip plugin-loading) — not duplicates — but if both are
  filed, cross-link them so each maintainer sees the adjacent friction.