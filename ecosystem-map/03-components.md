# L3 · Discovery and acquisition

[Runtime](02-runtime.md) → Components → [Code](04-reference-lifecycle.md)

```mermaid
flowchart LR
  subgraph R["dsh-rhythm"]
    T["index.ts · discover"] -->|search| C["catalog.ts"]
    T -->|creates job| P["prepare.ts · acquisition"]
    P -->|inspects dance pack| S["simfile.ts"]
  end
  subgraph D["dsh-tool-download"]
    I["index.ts · submit tool"] -->|submits input| B["download.ts · DownloadService"]
    B -->|lookup| V["providers.ts · References"]
  end
  T -.->|issue via acquisitionRefs| V
  B -->|job.prepare| P
```

| Change | Check downstream |
| --- | --- |
| [Catalog hit fields](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/catalog.ts#L5-L26) | [Discovery](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/index.ts#L23-L34) removes file and URL fields before returning results. A metadata-only hit cannot issue a job. |
| [Reference service](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/providers.ts#L6-L31) | [Consumer interface](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/index.ts#L19-L27) is structural. Check namespace, owner and job arguments on both sides. |
| [Job output](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/prepare.ts#L49-L97) | [Download service](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/download.ts#L195-L216) calls the callback and rejects an empty file list. |

The arrows cross in both directions because one side registers a job and the other invokes it. This is not evidence of a circular package dependency.
