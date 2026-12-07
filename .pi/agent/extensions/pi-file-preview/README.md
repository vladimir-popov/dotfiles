# Preview mentioned files in Pi

Use `/preview-files` in Pi's interactive TUI. The picker shows existing files mentioned by the user
or assistant in the latest exchange on the current branch, plus paths from `edit` and `write` calls.
Use Up/Down, `k`/`j`, or `л`/`о` on a Russian keyboard layout to move one line,
`Ctrl+U`/`Ctrl+D` for half a page, and Page Up/Down for a full page. Enter opens a preview near
the mentioned line; use Left/Right to pan long lines. Esc closes the popup from either view.

Press `/` in the preview to search the whole file, including off-screen lines. The search matches
literal text without regard to case. Enter keeps the highlights; `n`/`N` jump to the next/previous
match and wrap at either end. Esc while typing restores the prior view and search. To clear the
highlights, open `/` again and confirm an empty query.

In Pi’s fullscreen TUI, use the mouse wheel over the popup to scroll the file list or preview.
Drag over the preview text to select it. A drag starting in the popup
cannot select the transcript behind it. Only visible source text is copied, without line numbers
or borders. Pi’s `fullscreenCopyOnSelect` controls automatic copying; `Ctrl+X` (Pi’s copy binding)
copies a selection explicitly. In regular TUI mode, mouse selection is controlled by the terminal.

The default viewer is `bat`, with syntax colors and without its pager. If `bat` is unavailable,
Pi tries `cat`; it does not fall back on a file or viewer error. Configure the viewer and an
optional `bat` theme in `~/.pi/agent/settings.json`:

```json
{
  "pi-file-preview": {
    "viewer": "bat",
    "batTheme": "base16"
  }
}
```

Use `bat --list-themes` to see theme names. Omit `batTheme` to let `bat` choose its theme.
`/preview-files cat` or `/preview-files bat` overrides the configured viewer for one invocation.
This is a read-only text preview, with a 512 KiB input limit and a 4 MiB viewer output limit.

The extension does not bind keys. The [command shortcuts extension](../command-shortcuts/README.md)
binds `Alt+O` to `/preview-files` via `settings.json`, even when Pi runs inside Neovim.
