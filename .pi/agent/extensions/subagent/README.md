# Subagent extensions

Set `extensions` in an agent profile’s YAML frontmatter to control extension loading in its child Pi process. This does not change the parent session.

- Omit `extensions` to use normal Pi extension discovery.
- Set `extensions: []` to disable extension discovery, including built-in extensions. Built-in tools such as `read` and `grep` are unaffected. The subagent runner still loads its own response-ID logger.
- In a user profile (`~/.pi/agent/agents/*.md`), list the exact extension sources to load, using the same values as Pi’s `--extension` flag. Relative paths resolve from the task’s working directory.

```yaml
extensions:
  - ~/.pi/agent/npm/node_modules/pi-web-access/dist
  - builtin:codemode
```

The list replaces discovery; it does not add to it. Set `tools` separately to choose which tools the model can call. Project profiles may omit `extensions` or set it to `[]`, but cannot use it to explicitly load extension code.

## Subagent time limit

Each child has a five-minute wall-clock limit starting at launch. Parallel tasks and chain steps each get their own limit; time spent waiting to start does not count. Model and tool activity does not reset the limit. On timeout the task fails with a timeout message, and the extension sends `SIGTERM`, followed by `SIGKILL` if the child is still running after five seconds.

## OpenRouter request diagnostics

When OpenRouter sends an `X-Generation-Id` response header, the runner copies it to a `subagent.openrouter-generation` custom entry in the parent session JSONL immediately, before the response stream ends. The entry also records the HTTP status, agent, selected model and child PID. It does not include prompts, response bodies or any other headers, and it is not sent to the model.
