# Working agreement for coding agents

These rules apply to all changes in this repository.

## Design and implementation

- Keep the code **as modular as practical**. Prefer small modules with one responsibility, explicit types, pure kernel logic, and clear boundaries between UI, state, API, persistence, and rendering.
- Before adding functionality, trace the existing contract and reuse it where possible. Avoid copying a whole subsystem from another repository when a narrow adapter or compatible module is enough.
- Keep changes scoped and explain important trade-offs. Add focused tests for regressions and preserve existing behavior unless the task explicitly changes it.
- When borrowing public code or assets from another repository, check the license and attribution requirements, record the upstream repository and pinned revision, and adapt the imported code to this project's module boundaries. Do not paste secrets into source, commands, URLs, or chat.

## CI workflow handoff

- **Do not edit or create `.github/workflows/ci.yml` directly.**
- Put the proposed CI workflow at **`.github/workflows-updates/ci.yml`** instead. The user will manually copy it into `.github/workflows/ci.yml` when ready to enable it.
- Keep the workflow proposal self-contained and mention in the PR/summary that it is a handoff file, not an active GitHub Actions workflow.

## Visual testing

- Browser-based visual smoke tests should use `playwright-core` with `@sparticuz/chromium` as the browser provider. The Chromium package supplies its runtime libraries; do not make tests depend on a locally installed Chrome/Chromium or system packages.
- Test meaningful user-visible states and capture screenshots to an ignored artifacts directory. Do not commit generated screenshots unless specifically requested.
- Keep browser tests separate from fast unit tests so contributors can run the unit suite without launching a browser.

## Upstream repositories and credentials

- The user has authorized manually sourcing useful modules from other repositories. Prefer small, reviewed integrations over bulk-vendoring; note the upstream URL, pinned commit/release, license, local changes, and contract/conformance coverage.
- Do not request a GitHub token unless a specific private repository or an authenticated operation actually requires it. If needed, use Arena's configured GitHub connection or an environment/secret mechanism; never ask for or put a token in chat or commit it to the repository.
