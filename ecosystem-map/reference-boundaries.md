# Archived agent kernel and reference repositories

[Map](README.md) / [Dependency index](dependencies.md) / [Inventory](inventory.md)

## Context: OpenFileBot and its predecessor

[haven-core](https://github.com/openfilebot/haven-core) is the **archived predecessor to [OpenFileBot](agent-host.md)**. The diagrams record project history, not two production services running together.

The [OpenFileBot host](agent-host.md) loads plugins. By contrast, [haven-core](https://github.com/openfilebot/haven-core/blob/6be709ad34d61251992558daf5233e271bbbfaa3/package.json#L5-L23) starts its own TypeScript CLI with `npm run start:cli` and declares no production npm dependencies. Shared terms such as wallet and treasury do not establish a package relationship.

```mermaid
flowchart LR
  Operator -->|terminal| CLI["Archived haven-core CLI"]
  CLI --> Kernel["In-process kernel"]
  Kernel --> Stub["Local provider stub"]
  User["Chat user"] --> Host["OpenFileBot host"]
  CLI ---|historical predecessor only| Host
  Host --> Plugins["DSH plugins"]
```

## Historical runtime and components

The [CLI](https://github.com/openfilebot/haven-core/blob/6be709ad34d61251992558daf5233e271bbbfaa3/src/index.ts#L29-L72) registers an outbound callback and demo tools before startup. The [constructor](https://github.com/openfilebot/haven-core/blob/6be709ad34d61251992558daf5233e271bbbfaa3/src/kernel.ts#L62-L97) wires five core machines plus a provider stub into one registry. The [P project](https://github.com/openfilebot/haven-core/blob/6be709ad34d61251992558daf5233e271bbbfaa3/spec/sovereign-agent.pproj#L3-L37) lists model inputs including extension machines and safety specifications. Those inputs are not a deployment manifest.

```mermaid
flowchart TD
  CLI["CLI"] -->|publishInbound| Bus["MessageBus"]
  Bus -->|eInboundMessage| Loop["AgentLoop"]
  Loop -->|authorize and record cost| Treasury
  Loop -->|default request| Stub["ProviderStub"]
  Loop -.->|if installed| Pipeline["Inference pipeline"]
  Loop -.->|tool calls| Tools["ToolExecutor"]
  Loop -->|ePublishOutbound| Bus
  Bus -->|callback| CLI
  Boot["Kernel startup"] -->|unlock event| Wallet["WalletIdentity"]
  Boot -->|balance update| Treasury
```

## Code: one ordinary message

1. [Terminal input](https://github.com/openfilebot/haven-core/blob/6be709ad34d61251992558daf5233e271bbbfaa3/src/index.ts#L162-L166) calls [sendMessage](https://github.com/openfilebot/haven-core/blob/6be709ad34d61251992558daf5233e271bbbfaa3/src/kernel.ts#L198-L222). The kernel derives the session key from channel and chat ID. The [bus](https://github.com/openfilebot/haven-core/blob/6be709ad34d61251992558daf5233e271bbbfaa3/src/machines/MessageBus.ts#L79-L96) forwards the message to the loop.
2. The loop [requests authorization](https://github.com/openfilebot/haven-core/blob/6be709ad34d61251992558daf5233e271bbbfaa3/src/machines/AgentLoop.ts#L201-L230). A denial produces an outbound response without inference. On approval, [routing](https://github.com/openfilebot/haven-core/blob/6be709ad34d61251992558daf5233e271bbbfaa3/src/machines/AgentLoop.ts#L399-L406) selects the installed pipeline or the [stub](https://github.com/openfilebot/haven-core/blob/6be709ad34d61251992558daf5233e271bbbfaa3/src/machines/ProviderStub.ts#L57-L109). The default reply is not evidence of a live model call.
3. The [response handler](https://github.com/openfilebot/haven-core/blob/6be709ad34d61251992558daf5233e271bbbfaa3/src/machines/AgentLoop.ts#L256-L305) can dispatch tool calls. The [reply path](https://github.com/openfilebot/haven-core/blob/6be709ad34d61251992558daf5233e271bbbfaa3/src/machines/AgentLoop.ts#L335-L353) publishes to the bus and records expense. Startup supplies [development wallet and balance inputs](https://github.com/openfilebot/haven-core/blob/6be709ad34d61251992558daf5233e271bbbfaa3/src/kernel.ts#L129-L145); this trace does not demonstrate settlement.

**Test boundary:** the [integration harness](https://github.com/openfilebot/haven-core/blob/6be709ad34d61251992558daf5233e271bbbfaa3/src/integration-test.ts#L31-L38) imports middleware from a relative adapter directory missing from the [pinned root](https://github.com/openfilebot/haven-core/tree/6be709ad34d61251992558daf5233e271bbbfaa3). Its [pipeline setup](https://github.com/openfilebot/haven-core/blob/6be709ad34d61251992558daf5233e271bbbfaa3/src/integration-test.ts#L80-L99) is not the default CLI boot path. A separate local checkout may supply those files; the test was not run.

## Discovery and design, not runtime dependencies

| Repository | What a reader can use | What the snapshot does not establish |
| --- | --- | --- |
| [.github](https://github.com/openfilebot/.github/blob/c6f0d3eb5dd8e498973f1e005702b3e9c5a7703c/profile/README.md#L5-L7) | Organization profile linking the portal, apps and desktop | Deployment status or a build dependency |
| [awesome-haven](https://github.com/openfilebot/awesome-haven/blob/12addb00e754c11f72fe35b8d17f319876f89288/README.md#L5-L23) | Directory plus a [browser canvas visualization](https://github.com/openfilebot/awesome-haven/blob/12addb00e754c11f72fe35b8d17f319876f89288/planet/index.html#L21-L49). Its [push and PR workflow](https://github.com/openfilebot/awesome-haven/blob/12addb00e754c11f72fe35b8d17f319876f89288/.github/workflows/lint.yml#L1-L12) runs awesome-lint on Node 20. | Linting is not deployment. A catalog entry is not an import. |
| [haven-clients-experimental](https://github.com/openfilebot/haven-clients-experimental/blob/8f5389d2782bd0ad037b1566c742c413dc8698cd/clients/_template/HAVEN_SPEC.md#L1-L23) | A template asks authors to specify Arkiv filters, retrieval and gating. The [tree](https://github.com/openfilebot/haven-clients-experimental/tree/8f5389d2782bd0ad037b1566c742c413dc8698cd) contains contribution guidance and a template, not a completed client. | The checklist does not select a retrieval implementation. |
| [haven-cdn](https://github.com/openfilebot/haven-cdn/blob/bf88dbfe7b695d7936b4fab61faf2560540986fd/README.md#L3-L15) | A proposal for Arkiv metadata, IPFS caching and offline attestation checks | The [README-only tree](https://github.com/openfilebot/haven-cdn/tree/bf88dbfe7b695d7936b4fab61faf2560540986fd) supplies no server, deployment config or evidence that clients use it. |
