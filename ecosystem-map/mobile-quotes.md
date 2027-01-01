# Which SDK supplies a mobile trade quote?

[Map](README.md) / [Dependency index](dependencies.md) / [Other Android clients](android-playback.md)

## L1 · A quote is not a trade

The mobile trade panel asks for an estimated output and displays a minimum after slippage. It uses the Uniswap v4 SDK from launch-kotlin-sdk. The Mint Club library provides a different operation: calculating the reserve required to mint tokens against a bond.

```mermaid
flowchart LR
  U["Mobile user"] -->|enters amount| A["Haven Mobile"]
  A -->|read-only quote via RPC| V["Uniswap v4 Quoter"]
  V -->|estimated output| A
  C["Independent Mint Club caller"] -->|reserve query via RPC| B["Mint Club bond contract"]
```

The two paths are deliberately disconnected. [HavenTrade describes the replacement](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/mobile-app/feature-watch/src/main/kotlin/haven/mobile/feature/watch/HavenTrade.kt#L24-L33), and its [imports](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/mobile-app/feature-watch/src/main/kotlin/haven/mobile/feature/watch/HavenTrade.kt#L5-L15) and [feature dependencies](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/mobile-app/feature-watch/build.gradle.kts#L32-L34) confirm the current route. This does not rule out unrelated Mint Club users.

## L2 · Build and runtime boundaries

```mermaid
flowchart TB
  subgraph Build["Android CI runner"]
    S["launch-kotlin-sdk checkout"] -->|publishes two modules| M[("Local Maven repository")]
    F["Android cache checkout"] -->|publishes cache artifact| M
    G["Gradle"] -->|checks local artifacts| M
  end
  G -->|assembles APK| A["Android app process"]
  A -->|eth_call| R["Chain RPC endpoint"]
```

The [workflow](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/.github/workflows/android.yml#L24-L38) checks out two external repositories without explicit commit refs. Its older Haven-hvn SDK repository name resolved through GitHub to openfilebot/launch-kotlin-sdk during this inspection. The runner [publishes artifacts locally](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/.github/workflows/android.yml#L112-L125) before [APK assembly](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/.github/workflows/android.yml#L175-L197). The SDK is packaged code, not a hosted service.

**Cache version caveat.** [Mobile core-cache](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/mobile-app/core-cache/build.gradle.kts#L11-L15) requests 0.11.0, but the [inspected producer revision](https://github.com/openfilebot/foc-local-first-android/blob/8a8d10f92e4fba4c454b484518c5161df2eae419/build.gradle.kts#L7-L10) sets 0.11.1. Publishing that checkout alone would not supply the requested coordinate. [Gradle also checks Maven Central](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/mobile-app/settings.gradle.kts#L17-L22). Without a resolution report, neither the actual artifact nor a build failure is established.

## L3 · Components inside the app

| Component | Responsibility |
| --- | --- |
| [TradePanel](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/mobile-app/feature-watch/src/main/kotlin/haven/mobile/feature/watch/TradePanel.kt#L99-L119) | Parses the amount and asks HavenTrade for a quote. [Rendering](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/mobile-app/feature-watch/src/main/kotlin/haven/mobile/feature/watch/TradePanel.kt#L287-L294) distinguishes estimated and minimum output. |
| [HavenTrade](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/mobile-app/feature-watch/src/main/kotlin/haven/mobile/feature/watch/HavenTrade.kt#L160-L191) | Discovers a pool, constructs one exact-input hop and applies slippage to the returned amount. |
| [UniswapSdkProvider](https://github.com/openfilebot/launch-kotlin-sdk/blob/990182d66af30c0559b60d4c43caa1c04fd8b09f/uniswap-sdk-flow/src/main/kotlin/studio/zaha/uniswap/flow/Provider.kt#L30-L57) | Provides chain-specific SDK instances. The [flow module](https://github.com/openfilebot/launch-kotlin-sdk/blob/990182d66af30c0559b60d4c43caa1c04fd8b09f/uniswap-sdk-flow/build.gradle.kts#L1-L10) exposes the core SDK as an API dependency. |
| [UniswapSdk](https://github.com/openfilebot/launch-kotlin-sdk/blob/990182d66af30c0559b60d4c43caa1c04fd8b09f/uniswap-sdk/src/main/kotlin/studio/zaha/uniswap/sdk/UniswapSdk.kt#L530-L590) | Resolves the route, simulates the quote through RPC and decodes the result. |

The [app catalog](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/mobile-app/gradle/libs.versions.toml#L17-L27) and [producer coordinates](https://github.com/openfilebot/launch-kotlin-sdk/blob/990182d66af30c0559b60d4c43caa1c04fd8b09f/build.gradle.kts#L5-L10) agree on version 1.0.0. Matching coordinates do not identify the precise checkout behind an installed APK.

## L4 · One exact-input request

```mermaid
sequenceDiagram
  participant P as TradePanel
  participant H as HavenTrade
  participant S as Uniswap SDK
  participant R as RPC
  P->>H: quote(chain, token, direction, amount, slippage)
  alt No pool found
    H-->>P: No quote
  else Pool found
    H->>S: getQuote with one exact-input hop
    S->>R: eth_call to v4 Quoter
    alt Simulation succeeds
      R-->>S: Encoded result
      S-->>H: Output amount
      H-->>P: Estimated and minimum output
    else SDK call throws
      H-->>P: No quote
    end
  end
```

The [mobile adapter](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/mobile-app/feature-watch/src/main/kotlin/haven/mobile/feature/watch/HavenTrade.kt#L167-L184) returns null for both missing pools and caught SDK quote errors. A missing estimate alone cannot distinguish them. The [simulation](https://github.com/openfilebot/launch-kotlin-sdk/blob/990182d66af30c0559b60d4c43caa1c04fd8b09f/uniswap-sdk/src/main/kotlin/studio/zaha/uniswap/sdk/UniswapSdk.kt#L562-L590) is separate from the [swap controller](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/mobile-app/feature-watch/src/main/kotlin/haven/mobile/feature/watch/HavenTrade.kt#L193-L220).

### Independent Mint Club path

The [separate SDK build](https://github.com/openfilebot/mint-club-kotlin-sdk/blob/dc8fadfef627b77f27b23be87488904f52e8b894/build.gradle.kts#L7-L8) declares group club.mint and version 0.1.0. [MintClubSdk.network](https://github.com/openfilebot/mint-club-kotlin-sdk/blob/dc8fadfef627b77f27b23be87488904f52e8b894/src/main/kotlin/club/mint/sdk/MintClubSdk.kt#L23-L39) chooses an RPC configuration and creates a [NetworkClient](https://github.com/openfilebot/mint-club-kotlin-sdk/blob/dc8fadfef627b77f27b23be87488904f52e8b894/src/main/kotlin/club/mint/sdk/NetworkClient.kt#L40-L60). Its token facade [delegates reserve quotes](https://github.com/openfilebot/mint-club-kotlin-sdk/blob/dc8fadfef627b77f27b23be87488904f52e8b894/src/main/kotlin/club/mint/sdk/token/MintClubToken.kt#L85-L90) to [BondContract.getReserveForToken](https://github.com/openfilebot/mint-club-kotlin-sdk/blob/dc8fadfef627b77f27b23be87488904f52e8b894/src/main/kotlin/club/mint/sdk/contracts/BondContract.kt#L150-L159). This answers how much reserve a requested mint requires, not how much output a fixed swap input buys.
