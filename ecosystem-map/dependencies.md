# Dependency index

[Map](README.md) / [Inventory](inventory.md)

Read left to right for prerequisites and right to left for impact. Each row describes one observed use, not everything the repository depends on.

| Consumer | Provider | Kind and contract | Evidence |
| --- | --- | --- | --- |
| openfilebot | dsh-arr | Direct build input: Prowlarr and Gazelle, plus Simkl and Tag for MausBot | [Checkout and selection](https://github.com/openfilebot/openfilebot/blob/19907e18a779e20c688af12911af9638f4732a5d/docker/media-sources.sh#L18-L40) |
| openfilebot | dsh-tool-download | Direct build input and core profile plugin | [Pin](https://github.com/openfilebot/openfilebot/blob/19907e18a779e20c688af12911af9638f4732a5d/docker/media-sources.sh#L20-L21) · [Registration](https://github.com/openfilebot/openfilebot/blob/19907e18a779e20c688af12911af9638f4732a5d/docker/Dockerfile.mausbot#L244-L254) |
| openfilebot | dsh-rhythm | Direct build input, profile-specific activation | [Pin](https://github.com/openfilebot/openfilebot/blob/19907e18a779e20c688af12911af9638f4732a5d/docker/media-sources.sh#L22-L23) · [Profiles](https://github.com/openfilebot/openfilebot/blob/19907e18a779e20c688af12911af9638f4732a5d/docker/Dockerfile.mausbot#L248-L254) |
| dsh-tool-download | dsh-arr | Optional dynamic import of dsh-tool-prowlarr/links, made a direct workspace dependency by the host | [Import](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/download.ts#L42-L46) · [Export](https://github.com/openfilebot/dsh-arr/blob/e335961118cd82b2e132ccbf491a0d02fe7570e8/dsh-tool-prowlarr/package.json#L17-L20) · [Build wiring](https://github.com/openfilebot/openfilebot/blob/19907e18a779e20c688af12911af9638f4732a5d/docker/media-sources.sh#L42-L52) |
| dsh-rhythm | dsh-tool-download | Optional in-process service: acquisitionRefs.issue | [Consumer](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/index.ts#L57-L62) · [Provider](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/index.ts#L708-L730) |
| dsh-tool-download | dsh-rhythm | Conditional callback for rhythm jobs, not a hard dependency | [Invocation](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/download.ts#L195-L210) · [Implementation](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/prepare.ts#L49-L97) |
| dsh-rhythm | RSPlaylist | Optional HTTPS guitar search | [Adapter](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/catalog.ts#L110-L131) |
| dsh-rhythm | StepMania Online | Optional HTTPS pack search | [Adapter](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/catalog.ts#L132-L144) |

## Reverse lookup

- **dsh-arr:** changing the links export affects downloader reference lookup. Changing package directories affects [host image assembly](agent-host.md). Updating a repository head alone does not update the host's default pins.

- **dsh-tool-download:** removing the registry affects downloadable results in dsh-rhythm, not catalog matching.
- **dsh-rhythm:** changing the preparation contract affects rhythm jobs in dsh-tool-download. Its [direct URL and magnet branches](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/download.ts#L316-L326) are separate.
- **External catalogs:** failures affect their respective search results; [other configured sources still contribute](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/catalog.ts#L165-L196).
