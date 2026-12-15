# Pi Learn English

This extension occasionally suggests one English improvement for a prompt entered in Pi's
interactive terminal. Feedback runs separately from the conversation. A valid correction
appears after the turn settles as an **English note** with the original phrase, a suggested
rewrite, and a brief reason. Notes are saved in the transcript, not sent to the conversation
model. Changed text has a dark red background in **Original** and a dark green background
in **Suggestion**. Unchanged text stays muted.

## Setup

Use Pi 1.8.0. Place this directory under `<agent-dir>/extensions/` (normally
`~/.pi/agent/extensions/`), or test it with `pi -e /path/to/pi-learn-english/index.ts`.
Add the optional `learn-english` section to the **agent-level** `settings.json`. Project settings
are ignored by this extension. Run `/reload` after editing the file.

```json
{
  "learn-english": {
    "chance": 0.2,
    "model": "exact-model-id",
    "provider": "exact-provider-id",
    "thinkingLevel": "off",
    "skipRules": ["Capitalize the first word of a sentence"],
    "originalHighlightColor": "#5f1717",
    "suggestionHighlightColor": "#164326"
  }
}
```

- `chance` is the probability of checking an eligible prompt, not of displaying a note. It
  defaults to `0.2`. Set `"chance": 0` to turn checks off. An invalid chance or an unreadable or
  malformed settings file also disables checks.
- `model` is the exact feedback model ID. If `provider` is omitted, the extension looks under
  the current conversation model's provider. An explicit `provider` fixes the lookup to that
  provider. If the configured model is absent, invalid, or not found, the extension uses the
  current conversation model. Without either model, it skips the check.
- `thinkingLevel` is separate from the conversation's setting. It defaults to `off`; invalid
  or unsupported values also use `off`.
- `skipRules` lists corrections to ignore, in plain English. Each rule must be a non-empty
  single line of up to 300 characters. The feedback model is asked to skip those corrections
  and look for another improvement. This is model guidance, not an exact filter on the note's
  **Why** field. Omit the setting or use `[]` to skip no rules.
- `originalHighlightColor` and `suggestionHighlightColor` are `#RRGGBB` background colors
  for changed text. They default to dark red (`#5f1717`) and dark green (`#164326`),
  respectively. Choose dark colors for contrast with the white highlight text. An invalid
  value warns and falls back to that field’s default.

`model` and `provider` also accept a whole-value environment variable reference, such as
`"model": "$LLM_MODEL"`. Set it when launching Pi (for example, `LLM_MODEL=exact-model-id pi`).
The extension reads the variable from Pi's environment when it loads settings. Unset, empty,
or invalid values warn and fall back to the conversation model. Other settings are read as JSON
literals.

Run `/pi-learn-english` to see the loaded check probability, the feedback model and thinking
level the extension would use in the current session, highlight colors, skipped rules, and
any configuration warnings. The command does not change settings or send a feedback request.

## What gets sent

Each check sends the **full text this extension receives from Pi's `input` event** with
feedback instructions (including any configured `skipRules`), even if no note is shown.
Earlier `input` handlers can rewrite that text. For example, if another extension expands a
shorthand into project text, the expanded text is sent for feedback even though you did not
type it. The extension does not attach conversation history, attachments, or tools.

If the feedback model is remote (including when the extension falls back to a remote
conversation model), that provider receives the full text in a separate request and may charge
for it. Set `"chance": 0` to stop sending prompts for feedback.

Checks have a 10-second deadline. Failed or canceled checks do not affect the conversation
and are not retried on a different model.

### Pi 1.8.0 input limitation

The extension uses Pi's `input` event to filter interactive, idle submissions. Pi 1.8.0 also
labels command-line initial prompts as interactive in the TUI. It can replay the first prompt
queued during compaction as a regular idle input without a queue marker. The extension cannot
distinguish those inputs from typed idle prompts and may check them too.
