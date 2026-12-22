# n8n-nodes-bluesky

n8n community node for posting to Bluesky (ATProto).

## Features

- Post to Bluesky with text
- **Automatic link and mention parsing** - Links and @mentions are automatically detected and parsed using ATProto's RichText API
- Upload images (up to 4 per post)
- Reply to posts
- Manual rich text facets (optional, overrides auto-parsing)
- Credential testing to verify connection

## Installation

```bash
npm install @boxingoctopus/n8n-nodes-bluesky
```

## Credentials

1. Go to https://bsky.app/settings/app-passwords
2. Create a new app password
3. Use your Bluesky handle (e.g., `username.bsky.social`) and the app password in the credentials

## Usage

1. Add the Bluesky node to your workflow
2. Configure credentials with your handle and app password
3. Enter the text you want to post
4. Links and mentions (@username) are automatically detected and parsed
5. Optionally:
   - Add images (comma-separated binary property names)
   - Add reply URI to reply to a post
   - Provide manual facets (overrides auto-parsing)
   - Disable auto-parsing if you want plain text only

## Releases

Every pull request merged into `main` is released to npm and GitHub Releases. A pull request runs lint, type-checking, unit tests and a build. The release workflow runs the tests again, then publishes. Releases run one at a time, in merge order.

A label on the pull request picks the version bump:

| Label | Effect |
| --- | --- |
| `release:major` | v1.3.1 becomes v2.0.0 |
| `release:minor` | v1.3.1 becomes v1.4.0 |
| `release:patch` | v1.3.1 becomes v1.3.2, and so does a pull request with no release label |
| `release:none` | Merge without publishing a release |

A check on each pull request fails when it has more than one of these labels, and the check says what merging it will release.

The git tag is the source of truth for the version (until the first tag exists, the release continues from the newest version on npm). The release sets `version` in the published package; `package.json` on `main` stays as it was in the merge. A release can also be run by hand: open Actions, choose Release, and pick the bump.

Secrets and variables:

- `NPM_TOKEN` (secret): an npm **Automation** token for publishing. Packages are published with npm provenance.
- `BLUESKY_TEST_HANDLE`, `BLUESKY_TEST_APP_PASSWORD`, optional `BLUESKY_TEST_SERVICE_URL` (secrets): a throwaway account for the integration tests. Without them those tests skip.
- `RELEASE_APP_ID` (variable) and `RELEASE_APP_PRIVATE_KEY` (secret): optional. `GITHUB_TOKEN` can't create the release tag on a commit that changes `.github/workflows/`, so a pull request that touches CI would fail to release. A GitHub App with **Contents** and **Workflows** read and write permissions can. Without it, label CI-only pull requests `release:none`.

`main` is protected (`scripts/setup-repo.sh` applies the labels, merge settings and ruleset; run it once as an admin): changes go through pull requests, the **Unit tests** and **Check release label** checks must pass, history stays linear, and force pushes and deletion are blocked.

## License

MIT
