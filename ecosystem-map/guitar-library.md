# From guitar catalog to offline library

[Map](README.md) / [Dependencies](dependencies.md) / [Other producer: agent tools](agent-host.md)

## L1 · Discovery is not playback

A player can see a song before its audio is available locally. The index answers which songs exist; the storage layer supplies the bytes. A cached catalog entry is not an offline copy.

```mermaid
flowchart LR
  O["Catalog operator"] -->|runs plugin| H["Haven CLI"]
  H -.->|configured publication| A["Arkiv records"]
  H -.->|configured upload| S["Content storage"]
  P["Player"] -->|selects song| G["FingersOnFire"]
  G -->|queries guitar group| A
  G -.->|fetches on miss| S
  G -->|reuses accessible song| L[("Device library")]
```

The [producer draft](https://github.com/openfilebot/haven-cli/blob/dfb45fe6860a73a499d0dc87f163a6b11fe15fef/haven_cli/plugins/builtin/ignition_catalog/core.py#L149-L163) places guitar fields under `payload.x.guitar`. The [client query and parser](https://github.com/openfilebot/FingersOnFire/blob/4d9e2f96b1ae7f1d4540650f464b4b2986278624/core/src/main/kotlin/fingersonfire/own/Library.kt#L104-L151) target `haven.guitar.full` and read those fields. This is a shared contract, not a direct CLI-to-game call. The client can consume compatible records from other publishers.

## L2 · Runtime boundaries

```mermaid
flowchart TB
  subgraph Publisher["Python process"]
    I["Ignition plugin"] -->|package paths and options| H["Haven pipeline"]
  end
  H -.->|group selection| A["Arkiv RPC"]
  subgraph Android["Android app process"]
    X["Index"] -->|arkiv_query| A
    B["Library"] -->|reads records| X
    B -->|checks local song| U[("Wallet-specific files")]
    B -->|requests bytes| F["FocPieces and foc-cache"]
  end
  F -->|piece retrieval| P["Storage providers"]
  F -.->|clear block| G["IPFS gateways"]
```

**Publisher boundary.** The [archive adapter](https://github.com/openfilebot/haven-cli/blob/dfb45fe6860a73a499d0dc87f163a6b11fe15fef/haven_cli/plugins/builtin/ignition_catalog/plugin.py#L368-L410) returns output paths, source metadata and pipeline options. The [sync selector](https://github.com/openfilebot/haven-cli/blob/dfb45fe6860a73a499d0dc87f163a6b11fe15fef/haven_cli/services/arkiv_sync.py#L117-L133) checks a group override before falling back to media kind. The draft alone does not prove a successful upload or that the override reached sync. That propagation remains unverified.

**Client boundary.** [MainActivity](https://github.com/openfilebot/FingersOnFire/blob/4d9e2f96b1ae7f1d4540650f464b4b2986278624/app/src/main/kotlin/fingersonfire/app/MainActivity.kt#L59-L66) wires the index, wallet, unlocker, storage adapter and local store into the library. The [build configuration](https://github.com/openfilebot/FingersOnFire/blob/4d9e2f96b1ae7f1d4540650f464b4b2986278624/app/build.gradle.kts#L40-L41) defaults to Rabdi testnet but permits another index endpoint. This describes source defaults, not a live deployment.

## L3 · Packages and interfaces

| Boundary | Implementation | Change impact |
| --- | --- | --- |
| Conversion | The [guitar extra](https://github.com/openfilebot/haven-cli/blob/dfb45fe6860a73a499d0dc87f163a6b11fe15fef/pyproject.toml#L63-L65) pins the same converter as the [MausBot installer](https://github.com/openfilebot/openfilebot/blob/19907e18a779e20c688af12911af9638f4732a5d/docker/rhythm/install.sh#L7-L11). | [Conversion](https://github.com/openfilebot/haven-cli/blob/dfb45fe6860a73a499d0dc87f163a6b11fe15fef/haven_cli/plugins/builtin/ignition_catalog/feedpak.py#L30-L60) reuses existing packages and checks new archives for audio. The [game parser](https://github.com/openfilebot/FingersOnFire/blob/4d9e2f96b1ae7f1d4540650f464b4b2986278624/core/src/main/kotlin/fingersonfire/chart/Feedpak.kt#L274-L284) requires a manifest and rejects major versions above 1. |
| Android library | [App Gradle](https://github.com/openfilebot/FingersOnFire/blob/4d9e2f96b1ae7f1d4540650f464b4b2986278624/app/build.gradle.kts#L72-L74) selects foc-cache 0.11.1. The producer sets [group and version](https://github.com/openfilebot/foc-local-first-android/blob/8a8d10f92e4fba4c454b484518c5161df2eae419/build.gradle.kts#L7-L10), [module name](https://github.com/openfilebot/foc-local-first-android/blob/8a8d10f92e4fba4c454b484518c5161df2eae419/settings.gradle.kts#L21) and [publication coordinates](https://github.com/openfilebot/foc-local-first-android/blob/8a8d10f92e4fba4c454b484518c5161df2eae419/foc-cache/build.gradle.kts#L34-L39). | The [release workflow](https://github.com/openfilebot/foc-local-first-android/blob/8a8d10f92e4fba4c454b484518c5161df2eae419/.github/workflows/publish.yml#L35) targets Maven Central. This is a binary dependency, not a source copy. Matching coordinates do not prove binary provenance. |
| Storage adapter | [FocPieces](https://github.com/openfilebot/FingersOnFire/blob/4d9e2f96b1ae7f1d4540650f464b4b2986278624/app/src/main/kotlin/fingersonfire/app/FocPieces.kt#L39-L74) requests a [multi-piece session](https://github.com/openfilebot/foc-local-first-android/blob/8a8d10f92e4fba4c454b484518c5161df2eae419/foc-cache/src/main/kotlin/cloud/filecoin/foc/cache/FocCache.kt#L275-L287) without background prefetch, otherwise uses a [whole stream](https://github.com/openfilebot/foc-local-first-android/blob/8a8d10f92e4fba4c454b484518c5161df2eae419/foc-cache/src/main/kotlin/cloud/filecoin/foc/cache/FocCache.kt#L115-L128). | A session must yield the expected byte count. Clear content has a separate IPFS-indexed path. Neither case requires the game to import CLI code. |

## L4 · Opening a protected song

```mermaid
sequenceDiagram
  participant S as Shelf
  participant L as Library
  participant U as Unlocked store
  participant F as FocPieces
  S->>L: feedpak(item)
  L->>L: Check access, size and account
  alt Memory hit
    L-->>S: Open cached bytes
  else Wallet and local store available
    L->>U: Find by wallet and piece CID
    alt Valid local file
      L->>L: Parse and recheck account
      L-->>S: Return local song
    else Missing or unreadable file
      L->>F: Request piece during unseal
      F-->>L: Stored bytes
      L->>L: Unseal and parse Feedpak
      L->>U: Attempt local write
      L-->>S: Return parsed song if still current
    end
  end
```

[Shelf.browse](https://github.com/openfilebot/FingersOnFire/blob/4d9e2f96b1ae7f1d4540650f464b4b2986278624/core/src/main/kotlin/fingersonfire/game/Shelf.kt#L54-L66) calls [Library.feedpak](https://github.com/openfilebot/FingersOnFire/blob/4d9e2f96b1ae7f1d4540650f464b4b2986278624/core/src/main/kotlin/fingersonfire/own/Library.kt#L273-L319). The library checks access before memory or disk hits. After a successful local write it drops the redundant stored piece. If no local store is available, the protected path can still unseal without persisting a song. [Piece retrieval and clear reads](https://github.com/openfilebot/FingersOnFire/blob/4d9e2f96b1ae7f1d4540650f464b4b2986278624/core/src/main/kotlin/fingersonfire/own/Library.kt#L360-L381) are distinct paths.

For an offline failure, first distinguish an [index snapshot](https://github.com/openfilebot/FingersOnFire/blob/4d9e2f96b1ae7f1d4540650f464b4b2986278624/core/src/main/kotlin/fingersonfire/own/Library.kt#L75-L104) from a usable song file. Then check whether the current account is still eligible and the local package parses. These are code paths, not a live playback test.
