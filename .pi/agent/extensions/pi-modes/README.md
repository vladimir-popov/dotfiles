# Read-Only Mode Extension

This Pi extension adds `/ro` to switch to a restricted research tool set. Turning it off restores
which tools were active immediately before it was turned on. Mode state is session-runtime-local,
starts off, and is not persisted.

## Commands

- `/ro`, `/ro toggle`, or the configured shortcut (**Alt+R** by default) toggles read-only mode.
- `/ro on` enables it; `/ro off` disables it.
- `/ro status` reports the current mode.

The shortcut works while you are composing a prompt and while Pi is working. It does not edit
or submit the editor draft. Switching does not cancel tool calls that have already been approved
or started. On macOS, configure Option as Meta in your terminal if Alt shortcuts are not recognized.

To change the shortcut, set `pi-modes.toggleShortcut` in `~/.pi/agent/settings.json` to a Pi key
string such as `"alt+o"`, then run `/reload`.

If another extension owns the session's tool set, mode changes are refused with a warning and
`/ro status` explains why. To opt in, listen for `tool-mode:before-change` on `pi.events` and
call `request.deny(reason)` synchronously.

Arguments are case-insensitive. Invalid or extra arguments display usage without changing mode.

## Footer

`Tools:` lists the tools declared for direct model calls in the latest provider request, whether
or not the model used them. Indirect-only tools are omitted. If `tool_search` exposes a tool,
it appears when the next request declares it. Switching `/ro` does not change this snapshot
until another request is made. Before the first request the footer is blank; `Tools: none`
means no tools were offered, and `Tools: ?` means the request format was not recognized.

## Read-only tools

The `pi-modes` section in `~/.pi/agent/settings.json` defines complete `readOnlyTools` and
`editingTools` arrays. Read-only mode allows only tools listed in `readOnlyTools` that are
available in the current session; every other tool is blocked. The editing list also blocks
any editing tool listed in both arrays.
Bash is blocked by default. Each Bash call requires an interactive confirmation for the exact
command and, if approved, that call only. Without an interactive UI, Bash remains blocked.

## Installation

This extension is discovered from this directory as `index.ts` when the directory is placed in
`~/.pi/agent/extensions/` (or configured as an extension path in Pi settings). For local testing,
load the entry point with `pi -e /path/to/pi-modes/index.ts`.

## Tests

Run the automated behavior tests with a Node.js release that supports TypeScript type stripping:

```sh
node --experimental-strip-types --test index.test.ts
```
