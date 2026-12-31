# Background services: messages and search

[Map](README.md) / [Dependency index](dependencies.md)

## L1 · Independent service boundaries

The relay routes conversation traffic. The indexer turns chain operations into searchable documents. The inspected entry points do not connect these two services, and the diagrams do not assume they share a deployment.

```mermaid
flowchart LR
  U["Signal participant"] -.->|messages| B["XMTP relay"]
  W["Browser shoutbox"] -.->|XMTP room| B
  B -->|conversation thread| A["XMTP agent"]
  I["Arkiv indexer"] -->|reads operations and entities| N["Chain and Arkiv RPC"]
  I -->|updates search documents| Q["Quickwit"]
```

## Message relay

### L2 · Frontends and workers

The [systemd unit](https://github.com/openfilebot/xmtp-bridge/blob/b39bc69fe361fd3c597f4c15407f9e70a49d82f0/xmtp-bridge.service#L1-L12) starts the relay. The [binary](https://github.com/openfilebot/xmtp-bridge/blob/b39bc69fe361fd3c597f4c15407f9e70a49d82f0/crates/bridge/src/main.rs#L85-L128) creates only the configured frontends, runs a pacer for each, and supervises an agent worker. The [worker protocol](https://github.com/openfilebot/xmtp-bridge/blob/b39bc69fe361fd3c597f4c15407f9e70a49d82f0/crates/agent-link-xmtp/src/main.rs#L1-L12) uses line-delimited JSON over standard input and output.

```mermaid
flowchart LR
  subgraph Relay["Bridge process"]
    S["Signal frontend"] -.->|inbound| R["Router"]
    F["Shoutbox frontend"] -.->|inbound| R
    R -->|outbound| P["Per-network pacers"]
    R -->|persists mappings| D[("Session state")]
  end
  F -->|room events and replies| W["XMTP room worker"]
  R -->|requests over pipe| X["XMTP agent worker"]
  X -->|events over pipe| R
```

### L3 · Who owns a conversation?

The [external room hook](https://github.com/HavenCTO/web3-shoutbox-platform/blob/84115958a5159eaba1d1d8c672d13c3efe228d4f/src/hooks/useShoutboxRoom.ts#L94-L107) includes [standing bridge members](https://github.com/HavenCTO/web3-shoutbox-platform/blob/84115958a5159eaba1d1d8c672d13c3efe228d4f/src/lib/bridgeMembers.ts#L38-L50) when calculating additions. The [shoutbox adapter](https://github.com/openfilebot/xmtp-bridge/blob/b39bc69fe361fd3c597f4c15407f9e70a49d82f0/crates/frontend-shoutbox/src/lib.rs#L12-L31) treats a room as the routing identity, not each participant as a separate conversation. This is a protocol connection. It does not establish that every app named Shoutbox uses this widget or that a particular agent is online.

### L4 · Routing a reply

```mermaid
sequenceDiagram
  participant F as Frontend
  participant R as Router
  participant W as Agent worker
  participant P as Pacer
  F->>R: Accepted inbound event
  alt Existing thread
    R->>W: Route through known thread
  else New conversation
    R->>W: Request thread
    W-->>R: Thread opened
    R->>R: Record mapping
  end
  W-->>R: Reply event
  R->>R: Resolve destination and check cursor
  R->>P: Queue eligible reply
  P->>F: Deliver
```

[Inbound routing](https://github.com/openfilebot/xmtp-bridge/blob/b39bc69fe361fd3c597f4c15407f9e70a49d82f0/crates/bridge-core/src/router.rs#L217-L286) and [reply routing](https://github.com/openfilebot/xmtp-bridge/blob/b39bc69fe361fd3c597f4c15407f9e70a49d82f0/crates/bridge-core/src/router.rs#L291-L342) use opposite directions of the session mapping. The [runtime loop](https://github.com/openfilebot/xmtp-bridge/blob/b39bc69fe361fd3c597f4c15407f9e70a49d82f0/crates/bridge-core/src/runtime.rs#L39-L63) handles events and persists dirty session state. The diagram shows a successful route, not guaranteed delivery.

## Arkiv indexing

### L2 · Daemon and stores

The [Cargo package](https://github.com/openfilebot/arkiv-quickwit-indexer/blob/8a9c2a79f6c03d84c828b94587855fc5c20e8e43/Cargo.toml#L1-L19) names the executable project arkiv-quickwit-bridge. The [demo stack](https://github.com/openfilebot/arkiv-quickwit-indexer/blob/8a9c2a79f6c03d84c828b94587855fc5c20e8e43/demo-docker-stack/docker-compose.yml#L36-L93) shows Quickwit and the bridge as separate services. It is deployment configuration, not evidence of a live cluster.

```mermaid
flowchart LR
  B["Control loop"] -->|operation logs| E["Chain RPC"]
  B -->|entity at block| A["Arkiv RPC"]
  B -->|cursor and pending deletes| S[("SQLite")]
  B -->|NDJSON and delete tasks| Q["Quickwit"]
```

### L3 · Ingestion versus recommendation

[Main dispatch](https://github.com/openfilebot/arkiv-quickwit-indexer/blob/8a9c2a79f6c03d84c828b94587855fc5c20e8e43/src/main.rs#L94-L116) selects the separate recommendation command before [starting the ingestion loop](https://github.com/openfilebot/arkiv-quickwit-indexer/blob/8a9c2a79f6c03d84c828b94587855fc5c20e8e43/src/main.rs#L154-L164). The recommendation path [checks indexes](https://github.com/openfilebot/arkiv-quickwit-indexer/blob/8a9c2a79f6c03d84c828b94587855fc5c20e8e43/src/main.rs#L188-L196) and [scores and publishes](https://github.com/openfilebot/arkiv-quickwit-indexer/blob/8a9c2a79f6c03d84c828b94587855fc5c20e8e43/src/main.rs#L330-L348). No application dependency on this specific Quickwit deployment was verified. In particular, the [guitar client's Arkiv query](guitar-library.md) is not a Quickwit call.

### L4 · When can the cursor advance?

```mermaid
sequenceDiagram
  participant L as Control loop
  participant R as Chain and Arkiv
  participant Q as Quickwit
  participant S as SQLite
  L->>S: Read cursor and pending work
  L->>R: Fetch logs and check block hashes
  loop Each touched block
    L->>R: Hydrate applicable entities at block
    L->>Q: Submit document batches
    L->>S: Enqueue required deletes
    L->>Q: Submit pending delete tasks
    L->>S: Advance cursor after successful processing
  end
```

The loop [checks for reorganizations](https://github.com/openfilebot/arkiv-quickwit-indexer/blob/8a9c2a79f6c03d84c828b94587855fc5c20e8e43/src/control_loop.rs#L128-L156), [reads entity state at the block](https://github.com/openfilebot/arkiv-quickwit-indexer/blob/8a9c2a79f6c03d84c828b94587855fc5c20e8e43/src/control_loop.rs#L390-L404) and [ingests before scheduling deletes](https://github.com/openfilebot/arkiv-quickwit-indexer/blob/8a9c2a79f6c03d84c828b94587855fc5c20e8e43/src/control_loop.rs#L314-L326). An error returned by block processing prevents the [next cursor write](https://github.com/openfilebot/arkiv-quickwit-indexer/blob/8a9c2a79f6c03d84c828b94587855fc5c20e8e43/src/control_loop.rs#L175-L187). The loop also advances past empty ranges. A successful [delete-task submission](https://github.com/openfilebot/arkiv-quickwit-indexer/blob/8a9c2a79f6c03d84c828b94587855fc5c20e8e43/src/quickwit_client.rs#L49-L58) is not evidence that every query already reflects that deletion.
