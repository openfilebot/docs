# Quest and Wear OS: what happens when playback seeks?

[Map](README.md) / [Dependencies](dependencies.md) / [Guitar game](guitar-library.md) / [TV client](tv-playback.md)

## L1 · Two independent clients

A headset viewer and a watch listener both need playback to resume at a new position without restarting a transfer. Each app owns its player and cache. Similar Kotlin package names do not establish a dependency between apps.

```mermaid
flowchart LR
  V["Viewer"] -->|plays video| Q["Quest app"]
  L["Listener"] -->|plays audio| W["Wear OS app"]
  Q -->|reads local content| D[("Headset storage")]
  W -->|reads local content| S[("Watch storage")]
  Q -.->|fetches missing pieces| P["Storage providers"]
  W -.->|fetches missing pieces| P
```

## L2 · Playback services

Both manifests declare a Media3 session service: [Quest core-player](https://github.com/openfilebot/quest-openfilebot/blob/3ad24e47317c85d57aca3b83b750531ebf8dce15/core-player/src/main/AndroidManifest.xml#L20-L29) and [Wear app](https://github.com/openfilebot/haven-wear/blob/5b1381b6e1f05e2380049747d2de157077a8e8d4/app/src/main/AndroidManifest.xml#L49-L58). These are Android components, not remote services.

```mermaid
flowchart TB
  subgraph Quest["Quest application"]
    Q["PlaybackService and ExoPlayer"] -->|fee-aware factory| M["MediaStager"]
    M -->|HavenCache| A["core-cache / foc-cache 0.11.1"]
  end
  subgraph Wear["Wear OS application"]
    W["PlaybackService and ExoPlayer"] -->|progressive source| H["HavenDataSource"]
    H -->|prepare track| T["TrackFiles"]
    T -->|HavenCache| B["app / foc-cache 0.8.0"]
  end
```

[Quest constructs a fee-aware factory](https://github.com/openfilebot/quest-openfilebot/blob/3ad24e47317c85d57aca3b83b750531ebf8dce15/core-player/src/main/kotlin/app/ipfsmedia/core/player/PlaybackService.kt#L117-L135) with its stager. [Wear injects a data source factory](https://github.com/openfilebot/haven-wear/blob/5b1381b6e1f05e2380049747d2de157077a8e8d4/app/src/main/kotlin/haven/wear/playback/PlaybackService.kt#L39-L43) into a [progressive media source](https://github.com/openfilebot/haven-wear/blob/5b1381b6e1f05e2380049747d2de157077a8e8d4/app/src/main/kotlin/haven/wear/playback/PlaybackService.kt#L78-L86). Neither path needs the TV client's loopback HTTP server.

## L3 · Library version and source selection

| Boundary | Quest | Wear OS |
| --- | --- | --- |
| Resolved declaration | [0.11.1](https://github.com/openfilebot/quest-openfilebot/blob/3ad24e47317c85d57aca3b83b750531ebf8dce15/gradle/libs.versions.toml#L56) in [core-cache](https://github.com/openfilebot/quest-openfilebot/blob/3ad24e47317c85d57aca3b83b750531ebf8dce15/core-cache/build.gradle.kts#L14) | [0.8.0](https://github.com/openfilebot/haven-wear/blob/5b1381b6e1f05e2380049747d2de157077a8e8d4/gradle/libs.versions.toml#L25) via [version alias](https://github.com/openfilebot/haven-wear/blob/5b1381b6e1f05e2380049747d2de157077a8e8d4/gradle/libs.versions.toml#L82) in [app](https://github.com/openfilebot/haven-wear/blob/5b1381b6e1f05e2380049747d2de157077a8e8d4/app/build.gradle.kts#L128) |
| Source adapter | [HavenCacheImpl](https://github.com/openfilebot/quest-openfilebot/blob/3ad24e47317c85d57aca3b83b750531ebf8dce15/core-cache/src/main/kotlin/haven/mobile/core/cache/HavenCacheImpl.kt#L230-L254) calls [openSeekable](https://github.com/openfilebot/foc-local-first-android/blob/8a8d10f92e4fba4c454b484518c5161df2eae419/foc-cache/src/main/kotlin/cloud/filecoin/foc/cache/FocCache.kt#L197-L202) and [openFblSessionOrNull](https://github.com/openfilebot/foc-local-first-android/blob/8a8d10f92e4fba4c454b484518c5161df2eae419/foc-cache/src/main/kotlin/cloud/filecoin/foc/cache/FocCache.kt#L275-L288). | [HavenCacheImpl](https://github.com/openfilebot/haven-wear/blob/5b1381b6e1f05e2380049747d2de157077a8e8d4/app/src/main/kotlin/haven/mobile/core/cache/HavenCacheImpl.kt#L144-L151) calls [openSeekable at v0.8.0](https://github.com/openfilebot/foc-local-first-android/blob/16b5ecbb65820e8def3583aa420b7ab6cc1feab3/foc-cache/src/main/kotlin/cloud/filecoin/foc/cache/FocCache.kt#L182-L188). |
| Session owner | [MediaStager](https://github.com/openfilebot/quest-openfilebot/blob/3ad24e47317c85d57aca3b83b750531ebf8dce15/core-player/src/main/kotlin/app/ipfsmedia/core/player/MediaStager.kt#L349-L362) checks record key, piece CID and session state. | [TrackFiles](https://github.com/openfilebot/haven-wear/blob/5b1381b6e1f05e2380049747d2de157077a8e8d4/app/src/main/kotlin/haven/wear/playback/TrackFiles.kt#L96-L135) checks its track session map before preparing a new source. |

The versions are build declarations, not observations of installed binaries. The watch's [desugaring comment](https://github.com/openfilebot/haven-wear/blob/5b1381b6e1f05e2380049747d2de157077a8e8d4/app/build.gradle.kts#L58) mentions an older release; the dependency alias and version catalog determine the declared dependency.

## L4 · A seek on the watch

```mermaid
sequenceDiagram
  participant E as ExoPlayer
  participant D as HavenDataSource
  participant T as TrackFiles
  participant S as StreamingSession
  E->>D: Open at requested position
  D->>T: prepareStreaming(item)
  alt Streaming preparation
    T-->>D: Plain or protected session
    D->>S: Acquire borrower
    E->>D: Close current read
    D->>S: Release borrower
    E->>D: Reopen after seek
    D->>T: Look up session again
  else File preparation
    T-->>D: PlayFile
    D->>D: Use file delegate
  end
```

The [watch data source](https://github.com/openfilebot/haven-wear/blob/5b1381b6e1f05e2380049747d2de157077a8e8d4/app/src/main/kotlin/haven/wear/playback/HavenDataSource.kt#L65-L108) borrows a session for either streaming variant. [Closing the delegate](https://github.com/openfilebot/haven-wear/blob/5b1381b6e1f05e2380049747d2de157077a8e8d4/app/src/main/kotlin/haven/wear/playback/HavenDataSource.kt#L121-L131) releases that borrower. [TrackFiles](https://github.com/openfilebot/haven-wear/blob/5b1381b6e1f05e2380049747d2de157077a8e8d4/app/src/main/kotlin/haven/wear/playback/TrackFiles.kt#L168-L181) separately closes sessions. Reuse is possible, not guaranteed: the session must still be available.

**Quest takes a different route on a miss.** After checking staged files and existing sessions, [prepareStreaming](https://github.com/openfilebot/quest-openfilebot/blob/3ad24e47317c85d57aca3b83b750531ebf8dce15/core-player/src/main/kotlin/app/ipfsmedia/core/player/MediaStager.kt#L349-L396) tries a multi-piece manifest first. It then attempts a seekable stream if the piece is not cached. Otherwise it ensures the piece is cached and tries a local range source, falling back to staging if that preparation fails. [Session cleanup](https://github.com/openfilebot/quest-openfilebot/blob/3ad24e47317c85d57aca3b83b750531ebf8dce15/core-player/src/main/kotlin/app/ipfsmedia/core/player/MediaStager.kt#L490-L512) is separate from an individual read.

For a reported seek regression, record the device, library version and selected source path before comparing behavior. This trace establishes call order, not measured latency or device playback success.
