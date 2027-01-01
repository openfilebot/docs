# Repository inventory

[Map](README.md) / [Dependency index](dependencies.md)

Public repositories under openfilebot as of 2026-12-31. A linked path means that specific integration was traced, not that the entire repository was reviewed. Language is GitHub metadata, not evidence of a dependency.

| Repository | Primary language | Coverage |
| --- | --- | --- |
| [.github](https://github.com/openfilebot/.github) | Unspecified | [Organization profile](reference-boundaries.md) |
| [FeetOnFire](https://github.com/openfilebot/FeetOnFire) | TypeScript | [Browser wallet startup](desktop-clients.md) |
| [FingersOnFire](https://github.com/openfilebot/FingersOnFire) | Kotlin | [Song index and offline library](guitar-library.md) |
| [arkiv-quickwit-indexer](https://github.com/openfilebot/arkiv-quickwit-indexer) | Rust | [Block ingestion and cursor](services.md#arkiv-indexing) |
| [awesome-haven](https://github.com/openfilebot/awesome-haven) | HTML | [Catalog and canvas demo](reference-boundaries.md) |
| [docs](https://github.com/openfilebot/docs) | TypeScript | Map host |
| [dsh-arr](https://github.com/openfilebot/dsh-arr) | TypeScript | [Prowlarr release handoff](agent-host.md) |
| [dsh-rhythm](https://github.com/openfilebot/dsh-rhythm) | TypeScript | [Rhythm acquisition](03-components.md) |
| [dsh-tool-download](https://github.com/openfilebot/dsh-tool-download) | TypeScript | [Rhythm acquisition](03-components.md) |
| [fairhaven](https://github.com/openfilebot/fairhaven) | TypeScript | [Board adapter and SDK bridge](desktop-clients.md) |
| [foc-local-first-android](https://github.com/openfilebot/foc-local-first-android) | Unspecified | [Android cache integration](guitar-library.md) |
| [foc-local-first-rs](https://github.com/openfilebot/foc-local-first-rs) | Rust | [Cache, core and FFI source comparison](tv-playback.md) |
| [googlebook-openfilebot](https://github.com/openfilebot/googlebook-openfilebot) | Kotlin | [Googlebook playback and APK build](googlebook.md) |
| [haven-aol](https://github.com/openfilebot/haven-aol) | TypeScript | [TypeScript package and stream player](web-apps.md) |
| [haven-bay](https://github.com/openfilebot/haven-bay) | TypeScript | [Desktop provider and events](desktop-clients.md) |
| [haven-cdn](https://github.com/openfilebot/haven-cdn) | Unspecified | [Design only](reference-boundaries.md) |
| [haven-cli](https://github.com/openfilebot/haven-cli) | Python | [Guitar publication inputs](guitar-library.md) |
| [haven-clients-experimental](https://github.com/openfilebot/haven-clients-experimental) | Unspecified | [Client template](reference-boundaries.md) |
| [haven-core](https://github.com/openfilebot/haven-core) | Gnuplot | [Archived predecessor to OpenFileBot: TypeScript kernel and P model](reference-boundaries.md) |
| [haven-dapp](https://github.com/openfilebot/haven-dapp) | TypeScript | [Standalone video app and SDK aliases](web-apps.md) |
| [haven-mobile](https://github.com/openfilebot/haven-mobile) | Kotlin | [Trade panel and Android CI](mobile-quotes.md) |
| [haven-trade](https://github.com/openfilebot/haven-trade) | TypeScript | [Embedded and standalone trade](web-apps.md) |
| [haven-tunes](https://github.com/openfilebot/haven-tunes) | TypeScript | [Entity sync and bridge](desktop-clients.md) |
| [haven-wear](https://github.com/openfilebot/haven-wear) | Kotlin | [Watch playback and session reuse](android-playback.md) |
| [ic-kotlin](https://github.com/openfilebot/ic-kotlin) | Kotlin | [Maven modules and mobile transport](ic-clients.md) |
| [launch-kotlin-sdk](https://github.com/openfilebot/launch-kotlin-sdk) | Kotlin | [Uniswap quote and provider](mobile-quotes.md) |
| [mint-club-kotlin-sdk](https://github.com/openfilebot/mint-club-kotlin-sdk) | Kotlin | [Independent bond quote path](mobile-quotes.md) |
| [openfilebot](https://github.com/openfilebot/openfilebot) | TypeScript | [MausBot media profiles](agent-host.md) |
| [openfilebot-eval](https://github.com/openfilebot/openfilebot-eval) | JavaScript | [Music evaluation and fixture boundary](evaluation.md) |
| [quest-openfilebot](https://github.com/openfilebot/quest-openfilebot) | Kotlin | [Quest playback and storage selection](android-playback.md) |
| [redhaven](https://github.com/openfilebot/redhaven) | TypeScript | [Board source alias and SDK bridge](desktop-clients.md) |
| [vetkd_py](https://github.com/openfilebot/vetkd_py) | Rust | [Standalone extension and CLI copy](ic-clients.md) |
| [web3-desktop](https://github.com/openfilebot/web3-desktop) | TypeScript | [Bridge host and media integration](web-apps.md) |
| [webos-openfilebot](https://github.com/openfilebot/webos-openfilebot) | Dart | [Native playback and packaging](tv-playback.md) |
| [xmtp-bridge](https://github.com/openfilebot/xmtp-bridge) | Rust | [Messaging relay and routing](services.md#message-relay) |

Coverage: 30 implementation traces (including the archived haven-core predecessor), 4 reference or discovery repositories and 1 map host. All 35 public repositories are classified in this snapshot.

Scope limits: the CLI extension pin and Android cache resolution remain unverified. The traces do not cover every CLI draft-to-sync transition, host wallet and publishing plugin, dsh-arr tool or Rust CLI command. See the [overview](README.md) for the mapped paths.
