# @voxpelli/ast-grep-rules

**EXPERIMENTAL** staged extraction of the portable, project-authored
[ast-grep](https://ast-grep.github.io/) JSDoc/ESM lint rules.

[![npm version](https://img.shields.io/npm/v/@voxpelli/ast-grep-rules.svg?style=flat)](https://www.npmjs.com/package/@voxpelli/ast-grep-rules)
[![npm downloads](https://img.shields.io/npm/dm/@voxpelli/ast-grep-rules.svg?style=flat)](https://www.npmjs.com/package/@voxpelli/ast-grep-rules)
[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/voxpelli/ast-grep-rules)
![human-directed, AI-built](https://img.shields.io/badge/human--directed-AI--built-6B4FC8?style=flat)

> [!IMPORTANT]
> **Issues and pull requests live on [Tangled](https://tangled.org/voxpelli.com/ast-grep-rules)** — not on the
> [GitHub mirror](https://github.com/voxpelli/ast-grep-rules), where issues are disabled and only collaborators
> can open pull requests.

The rules encode house conventions shared across the voxpelli siblings:
JSDoc-typed JavaScript, ESM-only, prefer `unknown` over `any`. They are the
narrow, cross-repo-agreed slice.

Also ships an optional Claude Code
workflow under `workflows/` (an example script, not gated — see
[Applying these rules with an AI agent](#applying-these-rules-with-an-ai-agent)).

## Rules

| id | severity | catches | auto-fixable |
|----|----------|---------|--------------|
| `no-jsdoc-object-typedef` | warning | Named `@typedef {object} Name` followed by a typed `@property` or `@prop` tag in the same JSDoc block. Skips examples, fenced blocks and multiple typedefs. | **no** — remove `{object} ` only from the typedef tag |
| `no-jsdoc-any-type` | warning | `@param`/`@returns`/`@type`/`@property {any}` | **no** — the correct narrower type (`unknown`, a named type, a union) is context-specific; a machine can't pick it |
| `no-jsdoc-type-cast` | warning | JSDoc expression casts such as `/** @type {Target} */ (value)` | **no** — check the value or use a checked declaration |
| `no-inline-jsdoc-import` | warning | inline `import('module').Type` at a **use-site** inside a **JSDoc block** (`/** … */` only — `//` and plain `/* … */` prose are ignored). **Excludes** `@typedef {import(...)}` (a type ALIAS / cross-module re-export — the inline import IS the definition) and a `x is import(...).T` type-predicate position (the hoisted `@import` doesn't resolve there on the TS/JSDoc toolchain) | **no** — a correct fix must BOTH rewrite the inline ref → bare `Type` AND add a top-level `/** @import { Type } from 'module' */`; ast-grep's fix is node-local (matched comment only) and can't insert the second edit, so rewriting alone would leave `Type` undefined. Hoist by hand |

### Reviewing expression casts

The rule looks for a dedicated JSDoc `@type` tag immediately before a
parenthesized expression, including a cast at the start of a property
lookup, call or operator expression. It excludes control-flow parentheses,
function arguments and arrow parameters. Keep literal inference with `@type {const}` and
mark an untyped result with `@type {unknown}` before validating it.
The existing `no-jsdoc-any-type` rule handles bare `any`.

```js
const targets = /** @type {const} */ (['standard', 'coreone']);
const raw = /** @type {unknown} */ (JSON.parse(text));

// Avoid assuming input.value is a supported target.
// Check membership with a type guard before using the value.
if (guardedArrayIncludes(targets, input.value)) {
  selectPrinter(input.value);
}
```

This syntax check cannot prove whether a cast is safe. It deliberately skips
ordinary declarations, `@satisfies` and comments with leading prose. Review
interop cases manually. The optional sweep only processes its original
three rules. The new warning has no pilot data and is excluded from that sweep.

### Checking a consumer

Run `npm run test:consumer` on Linux with Git and npm to compare the rule
with TypeScript's JSDoc parser on three pinned filament-converter trees.
The test compares every diagnostic location, including the file and column,
with both the rules package's CLI and the converter's locked CLI.
It fetches public revisions and installs the pinned consumer dependencies in
a temporary directory with lifecycle scripts disabled. GitHub Actions runs
this check with `npm test`. Local `npm test` stays offline after installation.

### Editing object typedefs

Keep `/** @typedef {object} Bare */` intact. Removing its only type causes
TS8021. For a property-defined type, change only the declaration.

```diff
 /**
- * @typedef {object} PacketData
+ * @typedef PacketData
  * @property {object} metadata
  */
```

The published 0.1.0 rewrite replaces every `{object}` in a matched comment.
It also strips the property type in this example, which produces TS7005 under
strict checking. Avoid bulk updates with that release.

The [0.45.0 compatibility notes](./COMPAT-FIX-0-45.md) explain why the rules
use static messages. Comment binding works again in a local 0.51.4 check.
The replacement still needs to target only the typedef tag.

All four are `severity: warning` heuristics (house `SHOULD`s), so
`ast-grep scan` exits 0 on findings — they surface, they do not fail CI on their
own.

## Diagnostic structure — `message` / `note` / `metadata`

Each rule's diagnostic is authored as an **agent-executable instruction**, split
across three ast-grep fields ([rule config reference](https://ast-grep.github.io/reference/yaml.html))
with distinct jobs:

- **[`message`](https://ast-grep.github.io/reference/yaml.html#message)** — one
  line: *what* is wrong, rendered as the diagnostic headline. The rules are
  designed to interpolate the concrete captured tokens here
  (`$MOD`/`$TYP`, `$TAG`, `$NAME`) via
  [`transform`](https://ast-grep.github.io/reference/yaml.html#transform) — a
  regex named capture can't reach `message` directly, so it goes through
  `transform`. **Currently static.** The pinned ast-grep 0.45.0 broke
  comment-metavariable binding, so `$`-interpolation is suspended and messages
  carry the *what* without the *which token*. The `transform`-based form is
  documented in [`COMPAT-FIX-0-45.md`](./COMPAT-FIX-0-45.md) for reference.
- **[`note`](https://ast-grep.github.io/reference/yaml.html#note)** — multi-line
  markdown: the *ordered how-to-repair* (or, for the `any` rule, a decision
  tree). Rendered as the `= …` block beneath the message. Per the docs, `note`
  *"can contain markdown syntax, but it cannot reference meta-variables"* — so
  everything concrete stays in `message`; the note is the reusable procedure.
- **[`metadata`](https://ast-grep.github.io/reference/yaml.html#metadata)** —
  arbitrary machine-readable key/values, so a scout→apply harness can route a
  rule to a strategy **without parsing the prose**. ast-grep emits it in JSON
  output via
  [`ast-grep scan --json --include-metadata`](https://ast-grep.github.io/reference/cli/scan.html),
  so a harness reads the routing fields below straight from the scan result.

### `metadata` fields

Every rule carries the same five keys. Values are the options in use across this
package; the schema is open (ast-grep treats `metadata` as free-form), so a
consumer can add its own keys, but these five are the contract this package
documents:

| field | type | options | meaning |
|-------|------|---------|---------|
| `autofixable` | boolean | `true` · `false` | The rule has a [`fix:`](https://ast-grep.github.io/reference/yaml.html#fix) that fully repairs the finding node-locally, so [`ast-grep scan --update-all`](https://ast-grep.github.io/reference/cli/scan.html) (`-U`) is safe to run unattended. Currently **none** are `true`. See [Editing object typedefs](#editing-object-typedefs). |
| `edits` | number \| string | `1` · `2` · `context-dependent` | How many source edits a correct fix takes. `2` means the second edit lands in a **different location** than the match — which is exactly why ast-grep can't autofix it. `context-dependent` = the count depends on how the flagged value is used. |
| `applyMode` | enum | `manual` · `bulk` · `agent` · `judgment` | `manual` = edit only the specified tag. `bulk` = blind `--update-all`. `agent` = an LLM applies the deterministic recipe in `note`, then the `gate` verifies. `judgment` = needs genuine type judgment; the rule over-fires on legitimate cases the model must recognise and skip. |
| `cheapModelSafe` | boolean | `true` · `false` | Whether a cheap model (e.g. Haiku) applies the fix reliably **when gated by `gate`**. Calibrated from the pilot below — a measured value, not an aspiration. |
| `gate` | string | `tsc --noEmit` | The deterministic check that must pass after applying. This — not agent agreement — is what decides correctness; a wrong edit fails the gate. |

Per-rule values:

| rule | `autofixable` | `edits` | `applyMode` | `cheapModelSafe` | `gate` |
|------|---------------|---------|-------------|------------------|--------|
| `no-jsdoc-object-typedef` | `false` | `1` | `manual` | `true` | `tsc --noEmit` |
| `no-inline-jsdoc-import` | `false` | `2` | `agent` | `true` | `tsc --noEmit` |
| `no-jsdoc-type-cast` | `false` | `context-dependent` | `judgment` | `false` | `tsc --noEmit` |
| `no-jsdoc-any-type` | `false` | `context-dependent` | `judgment` | `false` | `tsc --noEmit` |

## Applying these rules with an AI agent

These rules are designed so a **cheap model can apply the fix from the diagnostic
alone**, made safe by the `tsc` gate rather than by agent consensus. In ESLint's
vocabulary: all four are currently `suggestion`-class — agent-in-the-loop or
manual, never a blind `--fix`. Review the matched comment before an edit.

**The `tsc` gate is the semantic backstop.** "Auto-fixable" is a *syntactic*
property: a structural detector (ast-grep, Semgrep) validates the *shape* of an
edit, not its *meaning*. `unknown` + narrow, gated by `tsc --noEmit`, is the
mechanism that makes cheap-model application safe — a semantically wrong edit
fails the gate even when it is syntactically valid.

**Two design laws** the `note`s follow (learned from applying the rules at scale):

1. **Tell the model that a downstream error can be the EXPECTED next step.**
   Hoisting an import, or swapping `any`→`unknown`, deliberately produces a tsc
   error at the next site — that error is the signal to add the second edit / the
   narrower, *not* to revert. Each `note` says so in as many words.
2. **Name the legitimate exceptions the rule over-fires on**, or the model
   mis-applies. `no-jsdoc-any-type`'s note names the two "leave it" cases: an
   untyped 3rd-party boundary value, and the `(...args: any[]) => any`
   top-function constraint (where `unknown[] => unknown` would reject typed
   handlers by contravariance).

### Calibrated cheap-model safety (pilot: 211 findings, 17 groupings)

| rule | raw cheap-model success | apply as |
|------|-------------------------|----------|
| `no-jsdoc-object-typedef` | 100% | manual delete of `{object} ` (auto-fix suspended by the 0.45.0 regression) |
| `no-inline-jsdoc-import` | ~99% | agent + `tsc` gate — the single miss was a duplicate `@import` (a TS2300), now pre-empted by the note's dedup instruction |
| `no-jsdoc-any-type` | ~4/9 | agent + gate, expect escalation to a stronger model — it is a judgment call, not a mechanical one |

The pilot measured agent edits. The object typedef case shows why a
single-location edit still needs a test that compares the entire output.

**Detection-only is forced by ast-grep, not a defect.** ast-grep's `fix` edits a
single node range, so a repair that requires a second edit elsewhere (the hoisted
top-level `@import`) simply can't be expressed as a `fix` — hence
`no-inline-jsdoc-import` is report-only by construction, and the `note` carries
the recipe a human or agent runs instead.

### Reusable sweep workflow

`workflows/haiku-jsdoc-sweep.js` packages the above as a runnable Claude Code
Workflow script: **scout → apply → recover → escalate → verify**, one agent per
*grouping* (a module, or a
file-batched slice of a monolith split by an inline-import cap). A cheap-model
fleet applies the fixes from the diagnostics; a stronger model recovers
stragglers; the repo's own gate is the deterministic cross-check; the run returns
a capability scorecard. It is a documented example, not gated by this package's
`ast-grep test` — pass a repo's `root` / `moduleGlobs` / `gate` via the
Workflow tool's `args` (see the header of the file for the full arg reference).
The workflow edits object typedefs one tag at a time and keeps the
project's own type check as the final gate.

## Consuming the rules

Point an [`sgconfig.yml`](https://ast-grep.github.io/reference/sgconfig.html)'s
[`ruleDirs`](https://ast-grep.github.io/reference/sgconfig.html#ruledirs) at this
package's `rules/` directory (or copy/vendor the individual `.yml` files). A
rule's own [`language:`](https://ast-grep.github.io/reference/yaml.html#language)
field scopes it to matching files automatically, so a single `ast-grep scan` over
your source runs each rule only against files of its declared language.

```yaml
# sgconfig.yml
ruleDirs:
  - node_modules/@voxpelli/ast-grep-rules/rules
```

The package's bundled `sgconfig.yml` +
[`rule-tests/`](https://ast-grep.github.io/guide/test-rule.html) are what
[`ast-grep test`](https://ast-grep.github.io/guide/test-rule.html) (the `check` /
`test:node` scripts) uses to prove each rule fires on a planted violation and
stays silent on the correct form — the ast-grep-native equivalent of a detector
self-test. The [`testConfigs`](https://ast-grep.github.io/reference/sgconfig.html#testconfigs)
in `sgconfig.yml` wires `rule-tests/` and its `__snapshots__/` together.

## ast-grep documentation

- [Rule config reference](https://ast-grep.github.io/reference/yaml.html) —
  [`message`](https://ast-grep.github.io/reference/yaml.html#message) ·
  [`note`](https://ast-grep.github.io/reference/yaml.html#note) ·
  [`metadata`](https://ast-grep.github.io/reference/yaml.html#metadata) ·
  [`severity`](https://ast-grep.github.io/reference/yaml.html#severity) ·
  [`transform`](https://ast-grep.github.io/reference/yaml.html#transform) ·
  [`fix`](https://ast-grep.github.io/reference/yaml.html#fix)
- [`ast-grep scan` CLI](https://ast-grep.github.io/reference/cli/scan.html) —
  `--update-all`/`-U`, `--json`, `--include-metadata`
- [Project config `sgconfig.yml`](https://ast-grep.github.io/reference/sgconfig.html)
  — `ruleDirs`, `testConfigs`
- [Testing rules](https://ast-grep.github.io/guide/test-rule.html) ·
  [Rewriting code (`fix`)](https://ast-grep.github.io/guide/rewrite-code.html)
