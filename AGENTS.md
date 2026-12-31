# pure

Personal writing and publishing site under the `yume` project family.

Before building or changing UI, read [DESIGN.md](DESIGN.md).

## Scope (v1)

- **Pages** include `/` (writing), `/<slug>` (article reading), `/about` (short bio, `water it / dry it` easter egg, prose works), and `/thoughts` (public personal fragments). Direct links work before Water and leave the navigation and lighting preferences unchanged.
- **Content boundary**: Public code repository (`projects/yume/pure`) separated from a private pure-Markdown content repository; built statically and deployed via GitHub Actions to Cloudflare.
