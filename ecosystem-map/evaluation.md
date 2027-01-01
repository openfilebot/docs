# What does a music evaluation exercise?

[Map](README.md) / [Host assembly](agent-host.md) / [Dependency index](dependencies.md)

## L1 · Evaluation boundary

The music runner measures an agent against a controlled task. It loads the host's music playbook and native tool definitions, but the inspected registry supplies fixture responses for catalog and tracker calls. A passing score does not prove that live services returned those results.

```mermaid
flowchart LR
  O["Evaluator"] -->|selects cases| E["Music evaluation"]
  E -->|loads profile and plugins| H["Installed agent stack"]
  E -->|runs controlled cases| F["Fixture services"]
  E -->|records outcomes| S[("Scorecard")]
```

## L2 · Runtime and installation

The [PowerShell installer](https://github.com/openfilebot/openfilebot-eval/blob/be83be54062cba9de837ddaf5650510b88f6882a/openfilebot/install-haven.ps1#L3-L34) targets an existing haven-mausbot container. It checks the profile before copying the evaluation, checks for an active-run lock and installs dependencies inside the evaluation directory. The [package manifest](https://github.com/openfilebot/openfilebot-eval/blob/be83be54062cba9de837ddaf5650510b88f6882a/openfilebot/curation/package.json#L1-L8) alone cannot reproduce the runtime.

```mermaid
flowchart TB
  I["Windows installer"] -->|copies evaluation| R
  subgraph Host["MausBot container"]
    R["Node runner"] -->|reads| P["Installed profile and playbook"]
    R -->|loads| T["Compiled plugin factories"]
    R -->|writes| D[("Case results and checkpoints")]
  end
```

The [runner's policy extraction](https://github.com/openfilebot/openfilebot-eval/blob/be83be54062cba9de837ddaf5650510b88f6882a/openfilebot/curation/native.mjs#L9-L15) depends on the [host profile text](https://github.com/openfilebot/openfilebot/blob/19907e18a779e20c688af12911af9638f4732a5d/docker/mausbot/profile.acp.patch.yml#L210-L216). The [music loader](https://github.com/openfilebot/openfilebot-eval/blob/be83be54062cba9de837ddaf5650510b88f6882a/openfilebot/curation/native-tools.mjs#L1-L4) invokes [loadPlaybook](https://github.com/openfilebot/openfilebot/blob/19907e18a779e20c688af12911af9638f4732a5d/docker/mausbot/bot-focus-core.mjs#L225-L236). These links identify compatible source interfaces, not the exact image installed on any machine.

## L3 · Registry composition

| Component | Boundary |
| --- | --- |
| [Native registry](https://github.com/openfilebot/openfilebot-eval/blob/be83be54062cba9de837ddaf5650510b88f6882a/openfilebot/curation/native-tools.mjs#L9-L21) | Imports installed DSH modules and compiled plugin files from the host. |
| [Catalog and tracker adapters](https://github.com/openfilebot/openfilebot-eval/blob/be83be54062cba9de837ddaf5650510b88f6882a/openfilebot/curation/native-tools.mjs#L56-L98) | Construct controlled results, including different availability states. They are not live discovery calls. |
| [Tool selection](https://github.com/openfilebot/openfilebot-eval/blob/be83be54062cba9de837ddaf5650510b88f6882a/openfilebot/curation/native-tools.mjs#L126-L145) | Registers selected tool definitions and checks their schemas. The list includes Prowlarr and download tools, not rhythm_search. |
| [Agent loop](https://github.com/openfilebot/openfilebot-eval/blob/be83be54062cba9de837ddaf5650510b88f6882a/openfilebot/curation/loop.mjs#L20-L34) | Drives a DSH session with an evaluation-provided response function. |

## L4 · One scored case

```mermaid
sequenceDiagram
  participant R as Runner
  participant T as Registry
  participant L as Agent loop
  participant S as Results
  R->>T: Build case-specific context
  T-->>R: Selected tools and context
  R->>L: Drive task with response callback
  L-->>R: Final response and trace
  R->>R: Grade case
  R->>S: Save row and refresh scorecard
```

The runner [constructs the registry](https://github.com/openfilebot/openfilebot-eval/blob/be83be54062cba9de837ddaf5650510b88f6882a/openfilebot/curation/native.mjs#L65-L72), [adapts loop messages](https://github.com/openfilebot/openfilebot-eval/blob/be83be54062cba9de837ddaf5650510b88f6882a/openfilebot/curation/native.mjs#L94-L110), [grades and checks saved rows](https://github.com/openfilebot/openfilebot-eval/blob/be83be54062cba9de837ddaf5650510b88f6882a/openfilebot/curation/native.mjs#L158-L170) and [persists run state](https://github.com/openfilebot/openfilebot-eval/blob/be83be54062cba9de837ddaf5650510b88f6882a/openfilebot/curation/native.mjs#L190-L202). This is a static trace of the native music path. No evaluation was started.
