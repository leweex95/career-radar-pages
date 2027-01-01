# Career Radar Pages development guide

Scope searches to the relevant UI modules, scripts, tests and workflows. Use `rg`
and avoid broad searches through generated public data and vendored dependencies.

## Ownership and publication

This repository hosts the static public UI. The private career-radar repository
owns collection, assessment and validated allowlisted exports. Preserve the
publication allowlist and keep private data, credentials, CVs and SQLite files
out of published artifacts. Do not infer eligibility or source health without
evidence. Preserve public data contracts and browser storage compatibility.

## Changes and verification

Follow the existing JavaScript module and Node test conventions. Run focused
`node --test` tests for changed modules and relevant scripts. For publication
changes, use `node scripts/validate-public-data.mjs` and review the Pages workflow
in .github/workflows/pages.yml. Consult health-ci.yml and independent-heartbeat.yml
for health and observation checks. Local tests do not establish deployment or
merge acceptance; review required PR checks.

Preserve staging isolation and read-only preview behavior. Avoid triggering live
collection or private workflows for routine checks. Review open PRs before
changing shared contracts. Add regression tests for changed behavior and update
README.md when publication or operational workflows change.

## Merge policy

Do not merge without user approval. When merging a PR on the user's behalf,
always use squash merge to keep the default branch commit history compact.
With GitHub CLI use `gh pr merge --squash`; with an API or connector explicitly
select `squash`. Never use merge commits or rebase merges. If squash merge is
unavailable, stop and report the blocker without falling back to another method.

Refactoring must reduce net implementation complexity. Justify increases in
maintained code, dependencies, execution paths or infrastructure. Give temporary
experiments retirement criteria. Prefer deletion and reuse over abstraction.
