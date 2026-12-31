# L4 · One selection, from search to file

[Components](03-components.md) / [Dependency index](dependencies.md)

```mermaid
sequenceDiagram
  participant A as Agent
  participant R as Rhythm discovery
  participant V as References
  participant D as DownloadService
  A->>R: rhythm_search(query)
  R->>R: search and rank hits
  alt Source and registry available
    R->>V: issue(namespace, owner, job)
    V-->>R: opaque ref
    R-->>A: result with ref
    A->>D: submit selected ref
    D->>V: lookup(ref, ownerSessionId)
    alt Missing, expired or different owner
      D-->>A: repeat search
    else Existing non-failed record
      D-->>A: reuse record
    else New work
      D->>D: store downloading record
      D-->>A: job handle and state
      D->>R: invoke job.prepare asynchronously
      R-->>D: prepared files
    end
  else No source or no registry
    R-->>A: availability without ref
  end
```

The diagram separates the response from background work; preparation is scheduled before the service returns, not triggered by the response.

1. [Discovery](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/index.ts#L23-L34) reports `metadata_only` for a hit without a source and `downloader_not_installed` for a usable source without the registry.
2. [References.issue and lookup](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/providers.ts#L13-L28) keep at most 2,048 entries, evicting the oldest on overflow. A reference expires after one hour and lookup requires an equal owner value.
3. [Submission](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/download.ts#L295-L315) resolves the job before checking for reusable work. Its content key incorporates owner, namespace and job identity, not just the random reference.
4. [Preparation](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/prepare.ts#L49-L97) stages output, records size and digest, and removes temporary files. [The caller](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/download.ts#L195-L216) treats zero files as failure.

**Integration check:** [discovery](https://github.com/openfilebot/dsh-rhythm/blob/b7695bc3831fe3b59b51a823f9de5f0228e5c736/src/index.ts#L57-L62) and [submission](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/index.ts#L545-L566) both use the agent ID. For an empty string, discovery keeps the string but [sessionIdOf](https://github.com/openfilebot/dsh-tool-download/blob/dd5bec2c72b5b3e461f765448046fcf78352843d/src/index.ts#L493-L498) returns undefined. That would fail the owner comparison. Whether a host supplies empty IDs is unverified.
