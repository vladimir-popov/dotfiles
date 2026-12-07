# Command shortcuts for Pi

Assign keys to extension slash commands in `~/.pi/agent/settings.json`:

```json
{
  "command-shortcuts": {
    "alt+o": "/preview-files",
    "alt+r": "/reload"
  }
}
```

Use Pi's key syntax (for example, `alt+shift+o`). Command arguments are optional:
`"alt+shift+o": "/preview-files bat"`. Remove an entry or set it to `null` to disable it.
Run `/reload` to apply changes and `/hotkeys` to see active bindings in the TUI.

Shortcuts leave the editor draft untouched. If the target command is missing, the shortcut warns
instead of sending text to the model. Built-in commands are not supported except `/reload`,
which runs through `/reload-local` and requires Pi to be idle. For built-in actions supported by
Pi's own keybindings, use `keybindings.json`.
