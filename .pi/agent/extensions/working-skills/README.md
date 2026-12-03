# Working Skills

A Pi extension that shows which skill instructions have been read during the
current agent activity. Successfully read skills are listed in Pi's `Working`
status message, for example:

```text
Working · skills: ticket, jira-markup
```

## Behavior

- At the start of an agent activity, the extension records the skill names and
  paths provided in the system prompt options.
- It observes `read` tool execution events and matches their paths against the
  recorded skill files. Paths relative to the project, prefixed with `@`, in
  the home directory (`~/...`), or expressed as `file://` URLs are supported.
- After a successful read, the skill name is added to the status message. A
  skill is listed at most once per activity; concurrent reads are supported.
- Failed reads and reads of unrelated files do not change the status.
- When the agent settles, the extension restores the default `Working` status
  and clears the activity's state.
- The extension does nothing when Pi has no UI.

The extension observes tool execution events; it does not intercept or block
`read` calls.

## Installation

Install or symlink this directory into Pi's extensions directory, or load
`index.ts` through the extension mechanism used by your Pi setup. Restart Pi or
reload extensions after installing it.

## Tests

`index.test.ts` contains tests for successful, parallel, failed, and unrelated
reads; status cleanup; refreshing the skill catalog; and operation without a UI.
