# L2 · Agent host and storage

[Context](01-context.md) → Runtime → [Components](03-components.md)

The two plugins communicate inside a Cordis host. Treating each repository as a separate web service would obscure the most important runtime constraint: the reference registry holds live callbacks in memory.

```mermaid
flowchart TB
  A["Agent tool caller"] -->|rhythm_search| H
  A -.->|download_file with selected ref| H
  subgraph H["Cordis host process"]
    R["dsh-rhythm"]
    D["dsh-tool-download"]
    M[("In-memory references")]
    R -.->|issues job| M
    D -->|provides and looks up| M
  end
  R -.->|HTTPS| C["External catalogs"]
  R -.->|reads| I[("Local inventory")]
  D -->|records job state| J[("Download store")]
  D -->|invokes preparation callback| R
  R -->|stages and moves files| O[("Output directory")]
```

A saved download record is not a saved reference. A fresh process cannot recover the old callback from a reference string; repeat discovery if the handle is gone. The search path still works without the provider.

Evidence: [service registration](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/index.ts#L708-L730), [registry lifetime](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/providers.ts#L6-L31), [record creation](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/download.ts#L295-L315), [catalog adapters](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/catalog.ts#L110-L190), [file staging](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/prepare.ts#L49-L97).
