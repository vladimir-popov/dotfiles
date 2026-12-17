# Configuration

Use this reference to choose where a setting belongs and to check its accepted values. Use [`/task config`](commands.md#command-reference) to inspect the effective settings for an active task.

Global settings go under the `task-workflow` key in `~/.pi/agent/settings.json` (or in
`settings.json` in `PI_CODING_AGENT_DIR`). The examples below show the settings object without
that wrapper. Project overrides live in
`<projectRoot>/.agents/task-workflow/config.json`; task settings for current-layout tasks live in
`<projectRoot>/.agents/task-workflow/<task-id>/config.json`. For deletion-mode overrides only,
historical tasks under `.agents/projects/<task-id>/` use
`<projectRoot>/.agents/projects/<task-id>/config.json`. Settings in existing task state files are
ignored and are not migrated.

## Profiles and environment values

Global settings may define named profiles alongside the `task-workflow` object. Select
one with the top-level `profile` property. The selector may be a literal profile name or
`"$VARIABLE_NAME"`, which reads that environment variable. An unset or empty selector
selects no profile; selecting a name that is not defined in `profiles` is an error.
Any setting value under `task-workflow` or in the selected profile can reference an
exported environment variable. This includes nested values, such as model IDs and array items.
Use `"$VARIABLE_NAME"` to read a string, or `"$json:VARIABLE_NAME"` to parse a JSON value
(such as `true`, `3`, `null`, an array, or an object). The reference must be the entire value:
keys, partial strings, and values returned from the environment are not expanded. An unset or
blank variable is a configuration error for settings (the profile selector behaves as described
above). Resolved values must pass the usual validation. Project and task config files do not
expand environment variables, so checked-in config cannot read your environment. Use references
for configuration, not secrets: some resolved settings can be copied into local files by
`/task config init`.

For example, put this in the global `settings.json`:

```json
{
  "task-workflow": {
    "phaseModels": {
      "implement": { "provider": "openrouter", "model": "work-model" }
    },
    "backgroundModels": {
      "help": { "provider": "openrouter", "model": "$PI_HELP_MODEL" }
    },
    "autoCommit": "$json:PI_AUTO_COMMIT"
  },
  "profile": "$PI_PROFILE",
  "profiles": {
    "home": {
      "phaseModels": {
        "implement": { "provider": "openrouter", "model": "$PI_HOME_MODEL" }
      }
    },
    "work": {
      "phaseModels": {
        "implement": { "provider": "openrouter", "model": "work-model" }
      }
    }
  }
}
```

For this example, export `PI_HELP_MODEL` with a model ID and `PI_AUTO_COMMIT` with `true`
or `false` before starting Pi. To select `home`, export `PI_PROFILE=home` and set
`PI_HOME_MODEL` to your model ID. To select `work`, export `PI_PROFILE=work`. Profiles contain normal
task-workflow settings; they do not alter project or task configuration semantics.

## Precedence and local overrides

From lowest to highest precedence: built-in defaults → global base → selected global profile →
project → task. `phaseModels`, `backgroundModels`, `phaseTools`, `additionalPhaseTools`,
`hotkeys`, and `statusColors` merge by key. Within a merged map, a more local entry replaces the
entire entry for that key. Other settings use the most local value. Missing keys inherit.

Run `/task config init project` or `/task config init task` to create a config without overwriting
an existing file. These commands copy the inherited `mode`, `deleteMode`, `manualReview`,
`autoCommit`, `include`, and `exclude`. Delete a copied key to resume inheriting that value.
Other settings continue to inherit. Use `/task config change` in the terminal UI to change mode,
deletion mode, manual review, and auto-commit for the active task; other task settings are preserved.
Edit the config file directly to change other values.

## Example: project settings

This project config sets interactive and background models independently:

```json
{
  "mode": "planned",
  "manualReview": true,
  "reviewCyclesBeforePause": 2,
  "autoCommit": false,
  "statusColors": {
    "taskName": "brightGreen",
    "currentSettings": "brightBlack",
    "currentPhase": "blue",
    "phaseDescription": "blue"
  },
  "phaseModels": {
    "implement": {
      "provider": "openrouter",
      "model": "openai/gpt-6-luna",
      "thinkingLevel": "medium"
    },
    "review": {
      "provider": "openrouter",
      "model": "openai/gpt-6-luna",
      "thinkingLevel": "high"
    }
  },
  "backgroundModels": {
    "transitionCheck": { "provider": "my-provider", "model": "reasoning-model" },
    "openQuestionsCheck": { "provider": "my-provider", "model": "fast-model" },
    "commitMessage": { "provider": "my-provider", "model": "fast-model" },
    "decisionExtraction": { "provider": "my-provider", "model": "reasoning-model" }
  },
  "additionalPhaseTools": {
    "research": ["my_web_search"],
    "roadmap": ["my_planning_tool"],
    "implement": ["my_nvim_tool"],
    "review": ["my_review_tool"]
  },
  "allowTreeNavigation": false,
  "snapshotMaxFiles": 4000,
  "snapshotMaxMiB": 100
}
```

The model IDs above are examples. Use a provider and model available in your Pi installation.

## Settings

| Property | Type and default | Effect |
| --- | --- | --- |
| `mode` | `planned` or `guided`; `planned` | Selects the [workflow mode](workflow.md#let-steps-be-boundaries-not-just-items-in-a-list). Legacy `semi-auto` resolves to `planned`; explicit `manual` remains supported for existing configs. |
| `help_language` | `en` or `ru`; `en` | Language used by contextual `/task help`. |
| `manualReview` | Boolean; `true` | In `planned`, pause for Manual Review after a clear automated review. Ignored in `guided` and legacy `manual`. |
| `autoCommit` | Boolean; `false` | Run auto-commit instead of waiting for the user, subject to the [commit checks](verification.md#close-the-step-with-the-reviewed-scope). |
| `deleteMode` | `trash` or `permanent`; `trash` | Move selected task data to the OS trash or delete it permanently. See [Deletion and index recovery](commands.md#deletion-and-index-recovery) for failure and confirmation behavior. |
| `statusColors` | Object; see below | Colors of the phase header. |
| `phaseModels`, `backgroundModels` | Objects; `{}` | Model overrides. See [Model settings](#model-settings) and [Background models](#background-models). |
| `provider`, `model`, `thinkingLevel` | Optional; unset | Default fields for configured model entries. See [Model settings](#model-settings). |
| `phaseTools`, `additionalPhaseTools` | Objects; no overrides | Replace or extend a phase's default tool set. See [Phase tool settings](#phase-tool-settings). |
| `allowTreeNavigation` | Boolean; `false` | Allows Pi's `/tree` in task sessions. See [session and state ownership](architecture.md#a-task-owns-progress-a-session-owns-a-conversation). |
| `hotkeys` | Object; see below | See [Hotkeys](#hotkeys). |
| `reviewCyclesBeforePause` | Nonnegative integer; `2` | Repair returns allowed per approved design before the [review checkpoint](verification.md#repair-checkpoint). `0` pauses on the first report with open findings. |
| `include`, `exclude`, `snapshotMaxFiles`, `snapshotMaxMiB` | See below | See [File scope and snapshot limits](#file-scope-and-snapshot-limits). |

`statusColors` defaults to `brightGreen` for `taskName`, `brightBlack` for `currentSettings`,
and `blue` for both `currentPhase` and `phaseDescription`. A color accepts an ANSI name (`black`,
`red`, `green`, `yellow`, `blue`, `purple`, `cyan`, `white`, or a `bright`-prefixed variant), a
0–255 palette index, or `#RRGGBB`. Unspecified colors keep their defaults.

## File scope and snapshot limits

`include` and `exclude` are arrays of glob patterns matched against project-relative paths for
baseline capture, implementation diffs, and Review Intake. Both default to `[]`: no allowlist
and no exclusions. The legacy `include: null` is also accepted and copied as `[]` by config init.
With a nonempty `include`, a path must match at least one pattern. The last matching `exclude`
pattern wins; `!` removes an exclusion but cannot override the allowlist. These filters do not
control tool access.

`snapshotMaxFiles` is a positive integer (default `4000`). `snapshotMaxMiB` is an integer from
`1` to `1000000` (default `100`). They bound the count and total MiB of files copied into an
implementation baseline or review snapshot, not the number of paths in a diff. See [what the
baseline captures](verification.md#capture-what-the-step-starts-from).

## Phase tool settings

`phaseTools` replaces a phase's default user-tool list; `additionalPhaseTools` adds tools without
removing defaults. Both accept keys `research`, `roadmap`, `prepare`, `implement`, `review`,
`manual-review`, and `commit`, with arrays of tool names containing ASCII letters, digits, `_`,
`:` or `-`. For each map `prepare` falls back to `implement` if omitted. Implementation uses
`additionalPhaseTools.implement`, not `phaseTools.implement`. The dedicated policies for
Replan, Review Intake, Complete, and Commit drafting still apply. See [the tool boundary](architecture.md#tools-are-a-phase-policy-not-a-sandbox).

## Model settings

A model object has this shape:

```json
{
  "provider": "openrouter",
  "model": "openai/gpt-6-luna",
  "thinkingLevel": "medium"
}
```

`phaseModels` accepts `review-intake`, `research`, `roadmap`, `prepare`, `implement`, and `review`; the `roadmap` entry also applies to Replan. For each field in a non-null `phaseModels` or `backgroundModels` entry, Task Workflow tries the entry first, then the effective top-level setting, then the session's setting. In global `settings.json`, the top-level workflow fields go directly inside `task-workflow`.
The resulting provider and model ID must identify a model Pi can find and authenticate.
`thinkingLevel` accepts `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, or `max`.

```json
{
  "provider": "openrouter",
  "model": "$PI_DEFAULT_WORKFLOW_MODEL",
  "thinkingLevel": "medium",
  "phaseModels": {
    "roadmap": { "model": "$PI_ROADMAP_MODEL" },
    "review": {}
  },
  "backgroundModels": {
    "help": { "thinkingLevel": "low" }
  }
}
```

An empty entry (`{}`) uses the workflow defaults and falls back to the session for anything still
unset. A `null` entry bypasses the defaults and any inherited override. A missing effective entry
leaves the session model in use, except that `prepare` falls back to `implement`. Across scopes,
a higher-precedence entry still replaces the whole lower-precedence entry; the top-level defaults
follow the normal precedence independently.

## Background models

Background operations do not change the interactive session's model. The `commitMessage` key
instead selects the model for the separate Commit session, where drafting is an ordinary Pi turn.

| Key | Background operation |
| --- | --- |
| `transitionCheck` | Check readiness when advancing a phase, including `/task next` and `/task accept`. |
| `openQuestionsCheck` | Look for unanswered questions or pending proposals after an assistant turn settles. |
| `commitMessage` | Select the model for the Commit session. |
| `decisionExtraction` | Extract and verify agreed Research decisions; finalize the roadmap and step design. |
| `help` | Generate contextual `/task help` explanations without changing the interactive session model. An omitted override uses the session model. |

```json
{
  "backgroundModels": {
    "transitionCheck": { "provider": "my-provider", "model": "reasoning-model" },
    "openQuestionsCheck": { "provider": "my-provider", "model": "fast-model" },
    "commitMessage": { "provider": "my-provider", "model": "fast-model" },
    "decisionExtraction": { "provider": "my-provider", "model": "reasoning-model" },
    "help": { "model": "reasoning-model" }
  }
}
```

During a Research transition, if either `transitionCheck` or `decisionExtraction` has a configured override,
readiness is checked first. Requirements and decisions are extracted in a separate request only if the transition
can proceed. Without either override, the session model performs both in one assessment.

The research model is selected when its session opens. Other overrides apply when their new phase session opens. Reopening a session with an already applied override keeps its saved model; changing configuration does not retroactively replace it. You can also change a session's model with Pi's normal controls.

## Hotkeys

Set `hotkeys` in the global `task-workflow` settings or selected global profile. These are global registrations: project and task settings do not change the keys. Map a command string without `/task` to a Pi key name; use `null` to disable a default. Command strings can include arguments (such as `"show roadmap.md"`) or a task ID (such as `"TASK-100500"`). Each active key must be unique within the extension. Reload Pi after changing the configuration. The first four entries below are the defaults:

```json
{
  "hotkeys": {
    "next": "alt+n",
    "accept": "alt+a",
    "status": "alt+s",
    "show": "alt+w",
    "list": "alt+l",
    "delete": null
  }
}
```
