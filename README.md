# n8n-nodes-bluesky

An [n8n](https://n8n.io) community node for posting to [Bluesky](https://bsky.app) over the AT Protocol. No runtime dependencies.

## Features

- **Post** text up to 300 characters, counted the way Bluesky counts them (emoji and accented letters count as one)
- **Links, @mentions, #hashtags and $cashtags** are detected automatically; mentions are resolved to DIDs
- **Link preview cards** for the first link in a post, with title, description and thumbnail from the page's Open Graph tags
- **Images**: up to 4, with alt text and their real aspect ratio (phone photos rotated by EXIF are handled)
- **Replies** that thread correctly, from a bsky.app link or an `at://` URI
- **Quote posts**, alone or combined with images
- **Languages** tag for the post
- **Delete** your own posts
- Works as a tool for n8n AI Agents

## Installation

In n8n, go to **Settings → Community Nodes → Install** and enter:

```
@boxingoctopus/n8n-nodes-bluesky
```

## Credentials

1. In Bluesky, open **Settings → Privacy and security → App passwords** and create one.
2. In n8n, create a **Bluesky API** credential:
   - **Service URL**: `https://bsky.social` for any account made on Bluesky, or your own PDS if you self-host. Not `bsky.app`, which is the website.
   - **Handle**: e.g. `yourname.bsky.social` (no `@`)
   - **App Password**: the one you just made
3. Click **Test**.

The node logs in once and reuses the session until it expires, so busy workflows don't run into Bluesky's login rate limit.

## Usage

### Post

| Field | Notes |
| --- | --- |
| Text | Up to 300 characters |
| Images | Comma-separated binary property names, e.g. `data, data2`. Max 4, each under 1 MB. |
| Alt Text | One line per image, same order as Images |
| Link Preview | On by default. Adds a card for the first link. Skipped when the post has images or a quote. |
| Link Preview URL | Card for this URL instead of the first link in the text |
| Reply To | bsky.app link or `at://` URI of the post you're replying to |
| Quote Post | bsky.app link or `at://` URI of the post to quote |
| Languages | Comma-separated, e.g. `en, fr` |
| Facets / Disable Auto-Parse | Supply your own `app.bsky.richtext.facet` JSON, or turn detection off |

The output includes the post's `uri`, `cid` and a `url` you can open in a browser.

### Delete

Give it a bsky.app link or `at://` URI of one of your own posts.

## Upgrading from 1.x

Existing workflows keep working; the parameters are the same. Differences:

- Link preview cards are now on by default. Turn off **Link Preview** to keep the old behaviour.
- Images no longer get the file name as alt text; set **Alt Text** instead.
- The 300-character limit now counts what you see, so posts with emoji that 1.x rejected now go through.

## Development

```bash
npm install
npm run build
npm test
npm run lint
```

Live tests post to a real account and then delete the post. They run when these are set (use a throwaway account):

```bash
BLUESKY_TEST_HANDLE=... BLUESKY_TEST_APP_PASSWORD=... npm run test:integration
```

### Publishing

The **Publish to npm** workflow publishes when `version` in `package.json` changes on `main`. It needs an npm **Automation** token stored as the `NPM_TOKEN` repository secret.

## Credits

Link, mention and hashtag detection is ported from [`@atproto/api`](https://github.com/bluesky-social/atproto) (MIT) so it matches the official apps.

## License

MIT
