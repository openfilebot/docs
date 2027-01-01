# IC client boundaries in Haven Mobile and Haven CLI

[Map](README.md) / [Dependency index](dependencies.md) / [Guitar publisher](guitar-library.md)

## L1 · Two independent consumers

Haven Mobile uses Kotlin libraries to communicate with a canister. Haven CLI uses a native Python extension for local operations in its optional ICP integration. These are separate paths, not a chain of calls from Android to Python.

## L2 · What runs in each process

```mermaid
flowchart TB
  subgraph Android["Android process"]
    A["HavenAolImpl"] --> P["IcCallWithPolling"]
    P --> T["ic-agent HttpTransport"]
    J["JNI adapter"] --> N["haven_vetkeys native library"]
  end
  T -->|call and readState| R["IC endpoint"]
  subgraph Python["CLI process"]
    H["Haven-AOL Python adapter"] -->|imports| E["PyO3 extension"]
  end
```

The [Android module](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/mobile-app/core-haven-aol/build.gradle.kts#L63-L66) declares both ic-agent and the umbrella artifact. Its [JNI adapter](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/mobile-app/core-haven-aol/src/main/kotlin/haven/mobile/core/haven/aol/vetkeys/JniVetKdUnwrap.kt#L12-L22) separately loads haven_vetkeys. A Kotlin dependency alone does not establish that it replaced the native adapter.

## L3 · Build graph and provenance

### Kotlin artifacts

The [SDK build](https://github.com/openfilebot/ic-kotlin/blob/5648694d63fe6a1d5cc8dc88407fd9ff977af527/build.gradle.kts#L17-L18) sets group io.github.haven-hvn and version 0.3.0. [Gradle settings](https://github.com/openfilebot/ic-kotlin/blob/5648694d63fe6a1d5cc8dc88407fd9ff977af527/settings.gradle.kts) map ic-kotlin to the ic-kotlin-umbrella directory. Its [API dependencies](https://github.com/openfilebot/ic-kotlin/blob/5648694d63fe6a1d5cc8dc88407fd9ff977af527/ic-kotlin-umbrella/build.gradle.kts#L39-L48) include the agent, Candid, CBOR and Android adapters. The [release workflow](https://github.com/openfilebot/ic-kotlin/blob/5648694d63fe6a1d5cc8dc88407fd9ff977af527/.github/workflows/publish.yml#L38-L48) builds before publishing to Maven Central.

### Python extension

The [CLI icp extra](https://github.com/openfilebot/haven-cli/blob/dfb45fe6860a73a499d0dc87f163a6b11fe15fef/pyproject.toml#L76-L82) requests the vetkd_py subdirectory of haven-cli at commit `3a257d6517b3584a3a419c0f102e017aad672cc5`. The older repository owner in that URL resolved to openfilebot/haven-cli, but GitHub returned HTTP 422, no commit found, for that SHA on 2026-12-31. **A fresh install from that pin is unverified.** The comparison uses the inspected CLI head, not the missing commit.

| Boundary | Standalone vetkd_py | CLI subdirectory |
| --- | --- | --- |
| Rust entry point | [src/lib.rs](https://github.com/openfilebot/vetkd_py/blob/ecd042a3194d5a5f632b45668b36195452243278/src/lib.rs#L239-L249) | [Same Git blob](https://github.com/openfilebot/haven-cli/blob/dfb45fe6860a73a499d0dc87f163a6b11fe15fef/vetkd_py/src/lib.rs#L239-L249) |
| PyO3 | [Compatible 0.30.1 requirement](https://github.com/openfilebot/vetkd_py/blob/ecd042a3194d5a5f632b45668b36195452243278/Cargo.toml#L10-L15) | [Exact 0.30.1](https://github.com/openfilebot/haven-cli/blob/dfb45fe6860a73a499d0dc87f163a6b11fe15fef/vetkd_py/Cargo.toml#L10-L15) |
| Maturin | [At least 1.13.2, below 2.0](https://github.com/openfilebot/vetkd_py/blob/ecd042a3194d5a5f632b45668b36195452243278/pyproject.toml#L1-L8) | [Exact 1.17.3](https://github.com/openfilebot/haven-cli/blob/dfb45fe6860a73a499d0dc87f163a6b11fe15fef/vetkd_py/pyproject.toml#L1-L8) |

Both entry points have Git blob ID `72e14336e7ce4f7e5a4f43f3f24e5dcdf515d9e9`. That proves identical file content, not identical wheels or automatic synchronization. The [CLI adapter](https://github.com/openfilebot/haven-cli/blob/dfb45fe6860a73a499d0dc87f163a6b11fe15fef/haven_cli/crypto/haven_aol_v3.py#L54-L83) imports the module at use time and handles a missing installation explicitly.

## L4 · Immediate replies and polling

```mermaid
sequenceDiagram
  participant A as HavenAolImpl
  participant P as IcCallWithPolling
  participant T as HttpTransport
  A->>P: Call with encoded argument
  P->>T: call
  alt Final reply
    T-->>P: Replied with final status
    P-->>A: Return reply
  else Accepted or pending
    loop Until final status or timeout
      P->>T: readState
      T-->>P: Status response
    end
    P-->>A: Reply or error
  end
```

[HavenAolImpl](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/mobile-app/core-haven-aol/src/main/kotlin/haven/mobile/core/haven/aol/HavenAolImpl.kt#L692-L708) invokes the app's [polling adapter](https://github.com/openfilebot/haven-mobile/blob/6c36a8413a9b515d9d1179c37584a700463f7bf1/mobile-app/core-haven-aol/src/main/kotlin/haven/mobile/core/haven/aol/IcCallWithPolling.kt#L46-L79), which calls the SDK's [transport interface](https://github.com/openfilebot/ic-kotlin/blob/5648694d63fe6a1d5cc8dc88407fd9ff977af527/ic-agent/src/main/kotlin/dev/ic/kotlin/agent/HttpTransport.kt#L19-L46). An accepted submission is not a final reply. For delayed requests, distinguish the SDK's [HTTP transport](https://github.com/openfilebot/ic-kotlin/blob/5648694d63fe6a1d5cc8dc88407fd9ff977af527/ic-agent/src/main/kotlin/dev/ic/kotlin/agent/HttpTransport.kt#L95-L128) from the app's polling interval and timeout.
