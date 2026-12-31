# OpenFileBot ecosystem map

Start with a user action, then follow it down to the code that implements it. The first path answers a specific question: **why can an agent find a chart but not download it?**

| Level | Question | View |
| --- | --- | --- |
| L1 · Context | Who uses the system and what does it rely on? | [Catalog discovery](01-context.md) |
| L2 · Runtime | Which parts run together and where does state live? | [Agent host and storage](02-runtime.md) |
| L3 · Components | Which repository supplies each interface? | [Discovery and download](03-components.md) |
| L4 · Code | What happens to one selected result? | [Reference lifecycle](04-reference-lifecycle.md) |

For the deployed shape, follow [how the MausBot image assembles its tools](agent-host.md). It explains why two profiles built from the same sources can offer different searches and why a reference from one process cannot be resolved by another.

For the guitar game, follow [a catalog entry into the offline library](guitar-library.md). This is a separate producer path: the CLI and the rhythm plugin share a converter, but the game does not call either producer.

For TV playback, follow [a webOS media request into Rust](tv-playback.md). Unlike the Android client, this build carries its own copy of the storage engine.

For headset and watch playback, [compare Quest and Wear OS](android-playback.md). Follow a seek through Media3 and see which cache APIs each app actually calls.

For mobile trading, [trace a gate-token quote](mobile-quotes.md). Compare the SDK the app loads with the separate Mint Club library, and see how CI supplies local Maven artifacts.

For browser apps, [compare the desktop bridge and shared SDK](web-apps.md). Trade exchanges messages with the desktop, while the video library uses Haven-AOL without joining that bridge.

For the other five [desktop clients](desktop-clients.md), compare local bridge adapters with Haven-AOL and follow Fairhaven's board code into Redhaven.

For agent testing, [trace a music evaluation](evaluation.md) to see which pieces come from the host and which use fixtures. For laptop playback, [compare Googlebook and Quest](googlebook.md) at the source and library boundaries.

For background services, [follow a message or an index update](services.md). The XMTP relay preserves conversation routing; the Arkiv indexer preserves block progress. Neither is a prerequisite of the other in the inspected paths.

For mobile and CLI integrations, [compare IC client packaging](ic-clients.md). Follow a mobile request through the Kotlin transport or check which Python extension the CLI requests.

For the archived [predecessor to OpenFileBot](reference-boundaries.md), follow a haven-core CLI message through its stub provider. This historical trace is separate from the current [agent host](agent-host.md).

For change impact, use the [dependency index](dependencies.md). For scope and remaining work, use the [repository inventory](inventory.md).

These are static implementation views, not a claim that every plugin is deployed. Arrows name calls or data movement. Dotted arrows indicate optional paths. Each step down narrows the scope; a repository is not necessarily a process.
