# Quick task 261223: get the animation work ready to merge

**Goal:** one PR that a person can merge: reviewed, security reviewed, green on Linux and macOS, with nothing private in it.

Not in scope (decided by the owner): tests on NVIDIA and on Windows.

## Steps

- [x] Three independent reviews: Studio editing, render engine, security
- [x] The CI steps on Linux before the PR
- [x] Correct every finding that is real; a regression test for each one that can have one
- [x] A second review of the corrections
- [x] Docs, changelog, licences and privacy check of all added files
- [x] Full test suite and typecheck on macOS, CI green on Linux
- [x] Commit, PR
