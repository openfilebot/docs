# Which tools does an agent actually get?

OpenFileBot succeeded the [archived haven-core kernel](reference-boundaries.md). The plugin paths here belong to OpenFileBot, not to that earlier kernel.

[Map](README.md) / [Dependency index](dependencies.md) / [Rhythm lifecycle](04-reference-lifecycle.md)

## L1 · Search and selection

An agent can search a media index or a chart catalog. Both return selections that the agent can pass to the downloader. The two kinds of reference look similar to the caller but identify different objects.

```mermaid
flowchart LR
  U["User"] -->|requests media| A["Agent"]
  A -->|release search| P["Prowlarr"]
  A -.->|chart search in specialist profiles| C["Rhythm catalogs"]
  A -->|submits selected reference| D["Acquisition tools"]
  D -->|writes results| F["Local files"]
```

This describes the [MausBot build](https://github.com/openfilebot/openfilebot/blob/19907e18a779e20c688af12911af9638f4732a5d/docker/Dockerfile.mausbot#L225-L254), not every image or a running installation. See the [catalog context](01-context.md) for the external chart sources.

## L2 · Image assembly and runtime

```mermaid
flowchart TB
  subgraph Build["Image build"]
    A["dsh-arr"] -->|four packages| W["pnpm workspace"]
    D["dsh-tool-download"] -->|standalone source| W
    R["dsh-rhythm"] -->|standalone source| W
    W -->|build and register| S["DSH profile templates"]
  end
  subgraph Runtime["MausBot container"]
    H["DSH process with selected profile"] -->|local API| P["Prowlarr service"]
    H -->|download state and files| V[("Domain storage")]
    H -.->|configured chart inventory| I[("Local catalog")]
  end
  S -->|profile configuration| H
```

The [source assembler](https://github.com/openfilebot/openfilebot/blob/19907e18a779e20c688af12911af9638f4732a5d/docker/media-sources.sh#L18-L40) checks out three repositories at overridable commit pins and moves selected packages into the build workspace. These are build inputs, not vendored copies in the host repository. The default pins match the source revisions traced here and in the [rhythm components](03-components.md).

The [base patch](https://github.com/openfilebot/openfilebot/blob/19907e18a779e20c688af12911af9638f4732a5d/docker/mausbot/profile.acp.patch.yml#L171-L193) configures the local Prowlarr endpoint and separates download state by domain when one is set. The [rhythm patch](https://github.com/openfilebot/openfilebot/blob/19907e18a779e20c688af12911af9638f4732a5d/docker/rhythm/rhythm.patch.yml#L1-L13) checks for domain inventory files. The [wrapper](https://github.com/openfilebot/openfilebot/blob/19907e18a779e20c688af12911af9638f4732a5d/docker/mausbot/dsh-acp-wrapper.sh#L87-L111) selects the DSH profile at launch.

## L3 · Profile composition

The [plugin registrations](https://github.com/openfilebot/openfilebot/blob/19907e18a779e20c688af12911af9638f4732a5d/docker/Dockerfile.mausbot#L244-L254) include Prowlarr and the downloader in the common set. Only the additions relevant to media are shown.

| Profile | Additional tools | Implication |
| --- | --- | --- |
| acp, acp-music | Gazelle | Music search does not imply rhythm search. |
| acp-movies, acp-tv | Simkl, Tag | These profiles share the same media additions. |
| acp-games | None | Only common tools in this build step. |
| acp-guitar, acp-stepmania | Rhythm | Both can register chart acquisition jobs. |

The host [adds a workspace dependency](https://github.com/openfilebot/openfilebot/blob/19907e18a779e20c688af12911af9638f4732a5d/docker/media-sources.sh#L42-L52) to the downloader's staged manifest. The downloader [imports the links subpath dynamically](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/download.ts#L42-L46), and the Prowlarr plugin [exports that subpath](https://github.com/openfilebot/dsh-arr/blob/e335961118cd82b2e132ccbf491a0d02fe7570e8/dsh-tool-prowlarr/package.json#L17-L20). Sharing one module instance matters because the release table lives in module memory, not in Prowlarr's database.

## L4 · Resolving a Prowlarr selection

```mermaid
sequenceDiagram
  participant A as Agent
  participant P as Prowlarr plugin
  participant L as Shared links module
  participant D as DownloadService
  A->>P: Search releases
  P->>L: storeReleaseLinks for eligible hit
  L-->>P: pl_ reference
  P-->>A: Release with reference
  A->>D: Submit reference
  D->>L: takeReleaseLinks
  alt Entry unavailable
    D-->>A: Repeat search
  else Entry found
    L-->>D: Original release links
    D->>D: Reuse scoped record or resolve link
  end
```

The [search loop](https://github.com/openfilebot/dsh-arr/blob/e335961118cd82b2e132ccbf491a0d02fe7570e8/dsh-tool-prowlarr/src/index.ts#L399-L420) skips reference issuance when neither link exists. The [links module](https://github.com/openfilebot/dsh-arr/blob/e335961118cd82b2e132ccbf491a0d02fe7570e8/dsh-tool-prowlarr/src/links.ts#L29-L57) keeps at most 1,000 entries. Despite its name, takeReleaseLinks reads without deleting. A process restart or eviction can invalidate the selection.

The [downloader](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/download.ts#L336-L365) prefers the stored download URL over the magnet field and checks for prior work before resolving it. A [colon-bearing reference](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/download.ts#L299-L315) takes a different branch entirely: it retrieves a provider callback from the [rhythm registry](04-reference-lifecycle.md). The one-hour rhythm expiry is not a rule for Prowlarr references.
