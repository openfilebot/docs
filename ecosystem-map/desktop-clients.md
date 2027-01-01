# Five clients of the Haven OS desktop

[Map](README.md) / [Trade and the desktop host](web-apps.md) / [Dependency index](dependencies.md)

## L1 · What the desktop shares

The [host lists these five browser origins](https://github.com/openfilebot/web3-desktop/blob/3bcf1e40973c0774c109787bd6c5c14525ed4f41/src/kernel/osBridgeHost.ts#L32-L42). Each application also registers a client in its own code. That establishes an integration path, not proof that a particular deployed page completed the handshake.

```mermaid
flowchart LR
  T["Haven Tunes"] -.->|provider and entities| H["Haven OS"]
  B["Haven Bay"] -.->|account and entity events| H
  G["FeetOnFire browser"] -.->|wallet state| H
  F["Fairhaven"] -.->|account and open events| H
  R["Redhaven"] -.->|account and open events| H
```

## L2 · Where registration runs

Each browser client runs its own adapter. The SDK below is bundled code, not a separate server. The host [responds to hello with welcome](https://github.com/openfilebot/web3-desktop/blob/3bcf1e40973c0774c109787bd6c5c14525ed4f41/src/kernel/osBridgeHost.ts#L241-L257).

| Client | Startup behavior | Build evidence |
| --- | --- | --- |
| [Tunes](https://github.com/openfilebot/haven-tunes/blob/90765f9e15474e57ce6d088b5a81e2d7980e672c/src/state/HavenContext.tsx#L305-L321) | Waits 2 seconds for welcome and adopts the host provider. [Entity refresh](https://github.com/openfilebot/haven-tunes/blob/90765f9e15474e57ce6d088b5a81e2d7980e672c/src/state/HavenContext.tsx#L232-L250) requests the haven prefix. | [Sibling SDK checkout](https://github.com/openfilebot/haven-tunes/blob/90765f9e15474e57ce6d088b5a81e2d7980e672c/.github/workflows/deploy.yaml#L48-L51) |
| [Bay](https://github.com/openfilebot/haven-bay/blob/f500e5f26ba2d91ac221c44a7d04df99252adbc4/src/App.tsx#L394-L435) | Waits 2 seconds, installs the provider and subscribes to account and entity changes. | [Sibling SDK checkout](https://github.com/openfilebot/haven-bay/blob/f500e5f26ba2d91ac221c44a7d04df99252adbc4/.github/workflows/deploy.yaml#L48-L51) |
| [FeetOnFire](https://github.com/openfilebot/FeetOnFire/blob/d709197d1b41d518701d69a630bed0e9f65f0541/src/social/wallet.ts#L30-L62) | Waits 1.2 seconds. A watch-only address is not selected as the active signing address. | [Browser build](https://github.com/openfilebot/FeetOnFire/blob/d709197d1b41d518701d69a630bed0e9f65f0541/.github/workflows/deploy.yml#L49-L62), not the Android client |
| [Fairhaven](https://github.com/openfilebot/fairhaven/blob/5cc88c6e43a3918257ced6000af162b39999ab11/apps/web/src/components/Providers.tsx#L33-L83) | Imports registration from Haven-AOL and listens for account, keyring and open-entity events. | [Checkout locations](https://github.com/openfilebot/fairhaven/blob/5cc88c6e43a3918257ced6000af162b39999ab11/.github/workflows/deploy.yml#L44-L57) |
| [Redhaven](https://github.com/openfilebot/redhaven/blob/e86fbe1c50dfc2111b85525210382fc457d2a35b/apps/web/src/components/Providers.tsx#L34-L86) | Uses the same SDK entry point with its own app ID and event handlers. | [Vendor preparation](https://github.com/openfilebot/redhaven/blob/e86fbe1c50dfc2111b85525210382fc457d2a35b/.github/workflows/deploy.yml#L50-L56) |

Tunes and Bay declare Haven-AOL but use their own bridge modules. Compare the [Tunes adapter](https://github.com/openfilebot/haven-tunes/blob/90765f9e15474e57ce6d088b5a81e2d7980e672c/src/lib/osBridge.ts), [Bay adapter](https://github.com/openfilebot/haven-bay/blob/f500e5f26ba2d91ac221c44a7d04df99252adbc4/src/lib/osBridge.ts#L1-L11) and [game adapter](https://github.com/openfilebot/FeetOnFire/blob/d709197d1b41d518701d69a630bed0e9f65f0541/src/social/os-bridge.ts#L1-L11) with the SDK's [registration](https://github.com/openfilebot/haven-aol/blob/bdccfa958f4bb536e3cda30081db1a07a1ea9fb5/packages/typescript/src/os-bridge.ts#L171-L184) and [welcome handling](https://github.com/openfilebot/haven-aol/blob/bdccfa958f4bb536e3cda30081db1a07a1ea9fb5/packages/typescript/src/os-bridge.ts#L250-L260). Similar protocol messages do not imply a common deployed implementation.

## L3 · The boards share code without calling each other

```mermaid
flowchart TB
  F["Fairhaven web"] -->|workspace import| C["Fairhaven board-core source"]
  R["Redhaven web"] -->|vendor source alias| C
  F -->|dynamic import| A["Haven-AOL bridge code"]
  R -->|dynamic import| A
  A -.->|browser messages| H["Desktop host"]
  F -->|query| I["Arkiv"]
  R -->|query| I
```

Fairhaven [declares a workspace dependency](https://github.com/openfilebot/fairhaven/blob/5cc88c6e43a3918257ced6000af162b39999ab11/apps/web/package.json#L15). Redhaven [aliases the same package name](https://github.com/openfilebot/redhaven/blob/e86fbe1c50dfc2111b85525210382fc457d2a35b/apps/web/tsconfig.json#L25) to a vendor directory. Its [setup script](https://github.com/openfilebot/redhaven/blob/e86fbe1c50dfc2111b85525210382fc457d2a35b/scripts/ensure-vendor.mjs#L37-L66) accepts an existing checkout or fetches a configured repository. The alias identifies the expected source layout, not the exact commit in a deployed build.

## L4 · From an Arkiv row to a board entity

```mermaid
sequenceDiagram
  participant A as Board adapter
  participant I as Arkiv
  participant C as Local board-core
  A->>I: Query entities
  I-->>A: Rows
  loop Each row
    A->>C: toRawEntity(row)
    C-->>A: Raw entity or undefined
  end
  A->>A: Filter undefined results
```

[Fairhaven](https://github.com/openfilebot/fairhaven/blob/5cc88c6e43a3918257ced6000af162b39999ab11/apps/web/src/lib/arkiv.ts#L139-L149) and [Redhaven](https://github.com/openfilebot/redhaven/blob/e86fbe1c50dfc2111b85525210382fc457d2a35b/apps/web/src/lib/arkiv.ts#L122-L132) both map results through the [board-core converter](https://github.com/openfilebot/fairhaven/blob/5cc88c6e43a3918257ced6000af162b39999ab11/packages/board-core/src/sdk.ts#L62-L86), exposed by the [package entry point](https://github.com/openfilebot/fairhaven/blob/5cc88c6e43a3918257ced6000af162b39999ab11/packages/board-core/src/index.ts#L1-L12). The desktop does not participate in this conversion.

For a missing board entry, compare the returned row and converter revision first. For a failed cross-app handoff, inspect the separate [Fairhaven Explorer request](https://github.com/openfilebot/fairhaven/blob/5cc88c6e43a3918257ced6000af162b39999ab11/apps/web/src/lib/desktop.ts#L30-L48) or [Redhaven Explorer request](https://github.com/openfilebot/redhaven/blob/e86fbe1c50dfc2111b85525210382fc457d2a35b/apps/web/src/lib/desktop.ts#L30-L48). Sending that request does not establish that Explorer opened.
