# Release process

Release Please reads Conventional Commits on `main` and keeps one release PR up to date.

1. Merge normal changes into `main`.
2. Review the Release Please PR. Check the proposed version and changelog. Before 1.0, `fix:` and `feat:` bump the patch and a breaking change bumps the minor, as in ayme (`release-please-config.json`).
3. Merge the release PR when the version is correct.
4. The `release-please` job creates the Git tag and GitHub Release. CI tests that commit, then the `publish-npm` job publishes the tested tarball.

Every release publishes under npm's `latest` tag.

## Failed publication

If npm publishing fails without a code change, fix the external cause and use GitHub Actions' **Re-run failed jobs** on the same workflow run. If the fix changes repository code, merge the fix and release a new version.
