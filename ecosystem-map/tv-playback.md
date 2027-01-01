# How webOS turns a storage request into a playback URL

[Map](README.md) / [Dependency index](dependencies.md) / [Compare Android](guitar-library.md)

## L1 · Viewer and storage

The player gets a URL on the TV itself. It requests byte ranges over HTTP while the native engine retrieves content from storage providers. The local server is part of the application, not a separately deployed backend.

```mermaid
flowchart LR
  V["Viewer"] -->|plays or seeks| T["webOS application"]
  T -->|requests content ranges| P["Filecoin storage providers"]
  T -->|buffers content| C[("TV memory and storage")]
```

See the [native transport contract](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/packages/haven_native/lib/foc_native.dart#L1-L17) and [range server](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/packages/haven_native/rust/vendor/foc-cache/src/media.rs#L1-L14). This view describes source behavior, not a measured playback session.

## L2 · What ships on the TV

```mermaid
flowchart TB
  subgraph TV["webOS application"]
    D["Flutter content service"] -->|worker messages| W["Dart content worker"]
    W -->|FFI handles| R["libhaven_native.so"]
    R -->|hosts| H["Loopback HTTP server"]
    M["Media player"] -->|HTTP Range| H
    H -->|reads session| E["Rust cache engine"]
  end
  E -->|piece reads| S["Storage providers"]
```

The [release workflow](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/.github/workflows/build-webos.yml#L85-L100) builds the ARM native library before packaging the Flutter application as an IPK. The [worker](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/lib/content/content_worker.dart#L129-L148) creates a cache on demand and keeps it for the worker lifetime. File handles have shorter lifetimes. The arrows distinguish control calls from the player's byte stream.

## L3 · Which Rust sources are compiled?

The [sync script](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/tool/sync_foc_vendor.sh#L9-L17) copies three crates from a local checkout. The [host manifest](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/packages/haven_native/rust/Cargo.toml#L31-L33) points to the copied foc-ffi, whose [local dependencies](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/packages/haven_native/rust/vendor/foc-ffi/Cargo.toml#L9-L12) mirror the [upstream layout](https://github.com/openfilebot/foc-local-first-rs/blob/3d5875dbce6c40bffca710f1aba5a16f05b3c75c/crates/foc-ffi/Cargo.toml#L9-L12). The standalone CLI is not copied.

The [vendor note](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/packages/haven_native/rust/vendor/VENDORED.md) identifies a dated working tree, not a commit. Comparing Git source trees at webOS `c5ad6ad` and Rust `3d5875d` gives the following result. This compares only the three src directories, not build outputs, manifests or tests.

| Crate | Source comparison | Review before a refresh |
| --- | --- | --- |
| foc-core | Identical Git tree ID | No source differences at these revisions. |
| foc-cache | Two files differ | Compare free-space arithmetic in [TV config](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/packages/haven_native/rust/vendor/foc-cache/src/config.rs) and [upstream config](https://github.com/openfilebot/foc-local-first-rs/blob/3d5875dbce6c40bffca710f1aba5a16f05b3c75c/crates/foc-cache/src/config.rs), plus tick updates in [TV stream](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/packages/haven_native/rust/vendor/foc-cache/src/stream.rs) and [upstream stream](https://github.com/openfilebot/foc-local-first-rs/blob/3d5875dbce6c40bffca710f1aba5a16f05b3c75c/crates/foc-cache/src/stream.rs). |
| foc-ffi | One file differs | The [TV serve function](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/packages/haven_native/rust/vendor/foc-ffi/src/lib.rs#L805-L815) enters the cache runtime to publish and start prefetching. The [upstream function](https://github.com/openfilebot/foc-local-first-rs/blob/3d5875dbce6c40bffca710f1aba5a16f05b3c75c/crates/foc-ffi/src/lib.rs#L805-L811) calls both directly. |

A fresh copy from that upstream revision would replace the TV-specific runtime handling. Check serving and seeking on the target before treating the revisions as interchangeable. The comparison does not establish which working tree originally supplied the copy.

## L4 · One open, serve and close cycle

```mermaid
sequenceDiagram
  participant D as Dart client
  participant W as Content worker
  participant F as Rust FFI
  participant H as Loopback server
  participant P as Player
  W->>F: Reserve and prepare file
  D->>W: ServeFile with worker ID
  W->>F: serveFile with native handle
  F->>H: Publish session and start prefetch
  F-->>W: Local URL
  W-->>D: URI
  P->>H: Request byte range
  H-->>P: Media bytes
  D->>W: Close file
  W->>F: Release native handle
```

1. [Worker preparation](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/lib/content/content_worker.dart#L246-L279) reserves the handle before the network-bound work. [Rust preparation](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/packages/haven_native/rust/vendor/foc-ffi/src/lib.rs#L620-L664) associates it with a streaming session.
2. [Dart serve](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/lib/content/content_service.dart#L103) sends a worker file ID. The [worker](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/lib/content/content_worker.dart#L195-L199) passes the corresponding native handle through the [FFI binding](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/packages/haven_native/lib/foc_native.dart#L195-L211).
3. [Native serving](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/packages/haven_native/rust/vendor/foc-ffi/src/lib.rs#L777-L818) publishes the session and returns the loopback URL. A returned URL establishes the handoff, not successful playback of every range.
4. [Worker cleanup](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/lib/content/content_worker.dart#L320-L327) calls the [native close function](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/packages/haven_native/rust/vendor/foc-ffi/src/lib.rs#L993-L1015). By contrast, [audio tag reads](https://github.com/openfilebot/webos-openfilebot/blob/c5ad6adcf5f4b77656ad695f03d3dba1cfd276f8/lib/content/content_worker.dart#L330-L350) request ranges directly through FFI rather than using the player's HTTP path.
