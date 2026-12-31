# Which browser apps depend on the desktop?

[Map](README.md) / [Dependency index](dependencies.md) / [Compare mobile quotes](mobile-quotes.md)

## L1 · Three browser entry points

Trade can run inside Haven OS or as a standalone page. The video library is a separate application. The [desktop host configuration](https://github.com/openfilebot/web3-desktop/blob/3bcf1e40973c0774c109787bd6c5c14525ed4f41/src/kernel/osBridgeHost.ts#L32-L42) lists Trade and explicitly excludes the video library as a bridge peer.

```mermaid
flowchart LR
  U["Browser user"] -->|opens workspace| H["Haven OS"]
  U -->|opens directly| T["Trade"]
  U -->|browses videos| V["Video library"]
  T -.->|embedded mode only| H
  T -.->|standalone mode| W["Injected wallet"]
  T -->|requests estimate| Q["Uniswap v4 quote service"]
```

The [web quote call](https://github.com/openfilebot/haven-trade/blob/8e47e63471295d74cabbf4efd42f447734ce905a/src/App.tsx#L568-L580) reaches [quoteTrade](https://github.com/openfilebot/haven-trade/blob/8e47e63471295d74cabbf4efd42f447734ce905a/src/services/trade99/trade.ts#L188-L218), which calls the [TypeScript SDK](https://github.com/openfilebot/haven-trade/blob/8e47e63471295d74cabbf4efd42f447734ce905a/src/services/trade99/trade.ts#L1-L3). The [mobile flow](mobile-quotes.md) also targets v4, but the implementations use different packages. Matching version numbers are not evidence of shared code.

## L2 · Runtime messages and build inputs

```mermaid
flowchart TB
  subgraph Build["Build time"]
    A["haven-aol TypeScript checkout"] -->|build package| P["dist exports"]
    A -->|resolve source aliases| N["Next.js build"]
    P -->|local file dependency| D["Desktop build"]
  end
  subgraph Browser["Browser runtime"]
    H["Desktop host"] -->|welcome and events| T["Embedded Trade"]
    T -->|hello and requests| H
    V["Standalone video library"]
  end
  D -->|ships| H
  N -->|ships| V
```

The SDK is a build input, not a fourth browser window. Trade has its [own build workflow](https://github.com/openfilebot/haven-trade/blob/8e47e63471295d74cabbf4efd42f447734ce905a/.github/workflows/deploy.yaml#L50-L60). Its [local bridge implementation](https://github.com/openfilebot/haven-trade/blob/8e47e63471295d74cabbf4efd42f447734ce905a/src/lib/osBridge.ts#L1-L11) uses the same channel string as the [host](https://github.com/openfilebot/web3-desktop/blob/3bcf1e40973c0774c109787bd6c5c14525ed4f41/src/kernel/osBridgeHost.ts#L14), not an import of the desktop application.

## L3 · Two ways to consume Haven-AOL

| Consumer | How the build finds the SDK | Runtime call site |
| --- | --- | --- |
| Desktop | [Sibling checkout](https://github.com/openfilebot/web3-desktop/blob/3bcf1e40973c0774c109787bd6c5c14525ed4f41/.github/workflows/deploy.yaml#L13-L23), [SDK build](https://github.com/openfilebot/web3-desktop/blob/3bcf1e40973c0774c109787bd6c5c14525ed4f41/.github/workflows/deploy.yaml#L57-L62) and [file dependency](https://github.com/openfilebot/web3-desktop/blob/3bcf1e40973c0774c109787bd6c5c14525ed4f41/package.json#L28) | [Kernel imports](https://github.com/openfilebot/web3-desktop/blob/3bcf1e40973c0774c109787bd6c5c14525ed4f41/src/kernel/aol.ts#L4-L14) use the [package subpaths](https://github.com/openfilebot/haven-aol/blob/bdccfa958f4bb536e3cda30081db1a07a1ea9fb5/packages/typescript/package.json#L25-L39). The [playback adapter](https://github.com/openfilebot/web3-desktop/blob/3bcf1e40973c0774c109787bd6c5c14525ed4f41/src/kernel/aol.ts#L304-L340) calls [createStreamingPlayback](https://github.com/openfilebot/haven-aol/blob/bdccfa958f4bb536e3cda30081db1a07a1ea9fb5/packages/typescript/src/stream-player.ts#L201-L217). |
| Video library | [Nested checkout](https://github.com/openfilebot/haven-dapp/blob/6364bbe6f77055de91fbe7e616b9d756a18ae4da/.github/workflows/deploy.yaml#L15-L20), [TypeScript paths](https://github.com/openfilebot/haven-dapp/blob/6364bbe6f77055de91fbe7e616b9d756a18ae4da/tsconfig.json#L28-L36) and [Next source resolution](https://github.com/openfilebot/haven-dapp/blob/6364bbe6f77055de91fbe7e616b9d756a18ae4da/next.config.mjs#L114-L147) | The [v4 content adapter](https://github.com/openfilebot/haven-dapp/blob/6364bbe6f77055de91fbe7e616b9d756a18ae4da/src/lib/haven-aol/haven-aol-decrypt-v4.ts#L23-L29) imports the [SDK entry point](https://github.com/openfilebot/haven-aol/blob/bdccfa958f4bb536e3cda30081db1a07a1ea9fb5/packages/typescript/src/index.ts#L20-L35) and [uses its v4 helper](https://github.com/openfilebot/haven-dapp/blob/6364bbe6f77055de91fbe7e616b9d756a18ae4da/src/lib/haven-aol/haven-aol-decrypt-v4.ts#L165-L176). |

The desktop workflow's older owner spelling resolved to openfilebot/haven-aol during inspection. Neither checkout step fixes the SDK commit in the cited configuration. The pinned SDK sources describe the inspected interface, not proof that both deployed builds contain identical revisions.

## L4 · Trade startup

```mermaid
sequenceDiagram
  participant T as Trade
  participant C as Bridge client
  participant H as Desktop host
  participant W as Injected wallet
  T->>C: Register haven-trade
  alt Standalone, no bridge
    T->>W: Read available accounts if present
  else Embedded
    C->>H: hello
    alt Welcome arrives in time
      H-->>C: welcome with wallet state
      C-->>T: Resolve welcome
      T->>H: Request entities via bridge
    else No welcome within 2500 ms
      C-->>T: No welcome
    end
  end
```

[Registration and initial state](https://github.com/openfilebot/haven-trade/blob/8e47e63471295d74cabbf4efd42f447734ce905a/src/App.tsx#L116-L153) distinguish two cases. If registration returns no bridge, Trade checks for an injected wallet. If registration succeeds but the welcome times out, the callback returns without setting bridge readiness. It does not enter the standalone branch.

The [client emits hello](https://github.com/openfilebot/haven-trade/blob/8e47e63471295d74cabbf4efd42f447734ce905a/src/lib/osBridge.ts#L357-L370), the [host sends welcome](https://github.com/openfilebot/web3-desktop/blob/3bcf1e40973c0774c109787bd6c5c14525ed4f41/src/kernel/osBridgeHost.ts#L241-L257), and the [client receives it](https://github.com/openfilebot/haven-trade/blob/8e47e63471295d74cabbf4efd42f447734ce905a/src/lib/osBridge.ts#L301-L318). Once initialized, [entity change events](https://github.com/openfilebot/haven-trade/blob/8e47e63471295d74cabbf4efd42f447734ce905a/src/App.tsx#L169-L177) trigger another refresh. This traces the code path, not a live wallet session.
