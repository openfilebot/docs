# L1 · Finding a playable chart

[Map](README.md) / Context → [Runtime](02-runtime.md)

An agent can return matching catalog entries without producing a file. Acquisition is a second action, available only for results with a usable source and a registered downloader.

```mermaid
flowchart LR
  U["Person looking for a chart"] -->|asks for a song or pack| A["Agent with rhythm tools"]
  A -.->|guitar metadata| R["RSPlaylist"]
  A -.->|dance pack metadata| S["StepMania Online"]
  A -.->|reads configured inventory| L["Local catalog or Ignition database"]
  A -->|returns matches and availability| U
  A -.->|prepares selected item| F["Local files"]
```

**What the catalog knows matters.** A pack summary alone does not establish song difficulty or BPM. When filters require those facts, an otherwise relevant result can disappear. Online source failures can also produce notices alongside partial results.

Evidence: [source selection and notices](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/catalog.ts#L165-L196), [result fields](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/index.ts#L23-L34), [prepared output](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/prepare.ts#L49-L97).
