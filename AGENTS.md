# pure

Personal writing and publishing site under the `yume` project family.

Before building or changing UI, read [DESIGN.md](DESIGN.md).

## Scope (v1)

- **Pages** include `/` (writing), `/<slug>` (article reading), `/about` (short bio, `water it / dry it` easter egg, prose works), and `/thoughts` (public personal fragments). Direct links work before Water and leave the navigation and lighting preferences unchanged.
- **Articles and About** use Markdown from the private content repository. GitHub Actions builds Astro and publishes static assets to the `pure` Worker using `cf`. The site has no R2 binding. `pure-images` serves images and `pure-publisher` serves the feed and accepts authenticated writes.
- **Thoughts** use Cloudflare R2 as the sole source of truth. The Worker stores images first, then publishes one Markdown object per entry. It serves the public list directly from R2. Publishing a thought requires no GitHub write, site rebuild, or second copy in the Obsidian vault.
- **On `/thoughts`**, fetch the latest entries when readers open or reload the page, restore it from browser history, or bring it back to the foreground. Preserve the reading position on return. While the page stays visible, do not poll or push new entries into the list.
