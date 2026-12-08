# Pi usage widget

Local subset of [@nijaru/pi-usage](https://github.com/nijaru/pi-usage) 0.0.11.
Pi discovers `index.ts` automatically in `~/.pi/agent/extensions/pi-usage/`.
Do not load the npm extension alongside it: both register `/usage`.

The muted widget sits above the editor, aligned to the right. It updates on model
selection and once a minute for the active provider:

- Codex shows remaining quota bars with reset times for the available windows.
- OpenRouter shows how much of the inference API key’s cap has been used,
  followed by the cap (for example, `$17.84 / $50`). Unlimited keys have no
  widget. This is not the OpenRouter account balance or total spend.

Run `/usage` for fresh details about the active provider, `/usage openrouter` or
`/usage openai-codex` for a specific provider, or `/usage all` for both. The
extension uses the credentials Pi already has; it does not use a management key.

Run the offline tests with `node --test index.test.ts` from this directory.
