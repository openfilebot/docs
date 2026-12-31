# Googlebook playback and its relationship to Quest

[Map](README.md) / [Quest and Wear OS](android-playback.md) / [Dependency index](dependencies.md)

## L1 · A player, not an agent host

The Googlebook application plays media through Android's player stack. Its [app dependencies](https://github.com/openfilebot/googlebook-openfilebot/blob/bf1156e58e94693efb5a9022d0af37c52088e273/app/build.gradle.kts#L88-L122) include local player and cache modules. The matching project names do not establish a dependency on the evaluation harness or a running agent.

## L2 · APK and runtime

```mermaid
flowchart LR
  U["Listener or viewer"] -->|opens media| A["Googlebook Android app"]
  subgraph APK["Application components"]
    A --> P["PlaybackService and ExoPlayer"]
    P --> M["MediaStager"]
    M --> C["HavenCacheImpl"]
    C --> F["foc-cache"]
  end
  F -->|stores pieces| D[("Device storage")]
```

The [Android workflow](https://github.com/openfilebot/googlebook-openfilebot/blob/bf1156e58e94693efb5a9022d0af37c52088e273/.github/workflows/android.yml#L140-L155) assembles a debug APK and a separate x86_64 variant. It [checks out the Android cache](https://github.com/openfilebot/googlebook-openfilebot/blob/bf1156e58e94693efb5a9022d0af37c52088e273/.github/workflows/android.yml#L29-L37) and [publishes to Maven Local](https://github.com/openfilebot/googlebook-openfilebot/blob/bf1156e58e94693efb5a9022d0af37c52088e273/.github/workflows/android.yml#L99-L106). The [version catalog](https://github.com/openfilebot/googlebook-openfilebot/blob/bf1156e58e94693efb5a9022d0af37c52088e273/gradle/libs.versions.toml#L81) requests 0.11.0, while the [inspected producer](https://github.com/openfilebot/foc-local-first-android/blob/8a8d10f92e4fba4c454b484518c5161df2eae419/build.gradle.kts#L7-L10) declares 0.11.1. The resolved artifact for a particular APK remains unverified.

## L3 · Shared source is not a shared package

Git blob comparisons at Googlebook bf1156e and Quest 3ad24e4 show where the implementations match. Equal blob IDs establish identical file contents, not which repository originated them.

| File | Googlebook and Quest | Consequence |
| --- | --- | --- |
| HavenCacheImpl | [Googlebook](https://github.com/openfilebot/googlebook-openfilebot/blob/bf1156e58e94693efb5a9022d0af37c52088e273/core-cache/src/main/kotlin/haven/mobile/core/cache/HavenCacheImpl.kt) and [Quest](https://github.com/openfilebot/quest-openfilebot/blob/3ad24e47317c85d57aca3b83b750531ebf8dce15/core-cache/src/main/kotlin/haven/mobile/core/cache/HavenCacheImpl.kt) match | The same adapter source can compile against different declared library versions. |
| StreamingSession | [Googlebook](https://github.com/openfilebot/googlebook-openfilebot/blob/bf1156e58e94693efb5a9022d0af37c52088e273/core-player/src/main/kotlin/app/ipfsmedia/core/player/StreamingSession.kt) and [Quest](https://github.com/openfilebot/quest-openfilebot/blob/3ad24e47317c85d57aca3b83b750531ebf8dce15/core-player/src/main/kotlin/app/ipfsmedia/core/player/StreamingSession.kt) match | Compare session ownership before investigating differences in borrower behavior. |
| FeeDataSource | [Googlebook](https://github.com/openfilebot/googlebook-openfilebot/blob/bf1156e58e94693efb5a9022d0af37c52088e273/core-player/src/main/kotlin/app/ipfsmedia/core/player/FeeDataSource.kt) and [Quest](https://github.com/openfilebot/quest-openfilebot/blob/3ad24e47317c85d57aca3b83b750531ebf8dce15/core-player/src/main/kotlin/app/ipfsmedia/core/player/FeeDataSource.kt) match | A change in one checkout does not update the other. |
| MediaStager | [Googlebook](https://github.com/openfilebot/googlebook-openfilebot/blob/bf1156e58e94693efb5a9022d0af37c52088e273/core-player/src/main/kotlin/app/ipfsmedia/core/player/MediaStager.kt#L331-L377) and [Quest](https://github.com/openfilebot/quest-openfilebot/blob/3ad24e47317c85d57aca3b83b750531ebf8dce15/core-player/src/main/kotlin/app/ipfsmedia/core/player/MediaStager.kt#L349-L396) differ | Trace each app's selection logic independently. |

## L4 · Selecting a playback source

```mermaid
flowchart TD
  A["Prepare streaming"] --> B{"Staged mode or reusable source?"}
  B -->|yes| C["Return file or session"]
  B -->|no| D{"Multi-piece session opens?"}
  D -->|yes| E["Stream through manifest"]
  D -->|no| F{"Uncached and seekable?"}
  F -->|yes| G["Stream a single piece"]
  F -->|no| H["Ensure local piece and try range source"]
  H -->|preparation fails| I["Stage playable file"]
  H -->|success| J["Return local range session"]
```

[PlaybackService](https://github.com/openfilebot/googlebook-openfilebot/blob/bf1156e58e94693efb5a9022d0af37c52088e273/core-player/src/main/kotlin/app/ipfsmedia/core/player/PlaybackService.kt#L117-L135) wires the media source factory to the stager. [MediaStager.prepareStreaming](https://github.com/openfilebot/googlebook-openfilebot/blob/bf1156e58e94693efb5a9022d0af37c52088e273/core-player/src/main/kotlin/app/ipfsmedia/core/player/MediaStager.kt#L331-L377) chooses the route. The [cache adapter](https://github.com/openfilebot/googlebook-openfilebot/blob/bf1156e58e94693efb5a9022d0af37c52088e273/core-cache/src/main/kotlin/haven/mobile/core/cache/HavenCacheImpl.kt#L228-L255) maps seekable and manifest requests onto separate library methods. This describes source selection, not an emulator playback test.
