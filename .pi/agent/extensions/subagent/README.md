# Subagent extensions

Set `extensions` in an agent profile’s YAML frontmatter to control extension loading in its child Pi process. This does not change the parent session.

- Omit `extensions` to use normal Pi extension discovery.
- Set `extensions: []` to disable all extensions, including built-in extensions. Built-in tools such as `read` and `grep` are unaffected.
- In a user profile (`~/.pi/agent/agents/*.md`), list the exact extension sources to load, using the same values as Pi’s `--extension` flag. Relative paths resolve from the task’s working directory.

```yaml
extensions:
  - ~/.pi/agent/npm/node_modules/pi-web-access/dist
  - builtin:codemode
```

The list replaces discovery; it does not add to it. Set `tools` separately to choose which tools the model can call. Project profiles may omit `extensions` or set it to `[]`, but cannot use it to explicitly load extension code.
