---
name: commit-message
description: Draft, improve, or review a Git commit message from supplied changes or the current project. Use calculate-diff when changes need to be inspected.
---

# Draft commit messages

If the user supplies a diff, a change summary, or a draft to revise, use that
material. Do not inspect unrelated working-tree changes.

If the changes must be discovered, load the `calculate-diff` skill. Use its
default scope unless the user requests `all`, which also includes non-ignored
untracked files. The direct command is `/skill:commit-message [all]`. If the
scope spans multiple repositories, ask which one to use.

If `calculate-diff` needs session history, start after the most recent earlier
commit-message request that produced a usable title and description, including
`/skill:commit-message` and legacy `/commit` invocations. Skip failed,
interrupted, or incomplete attempts. If none succeeded, start at the beginning
of the current session.

If the selected scope is empty or the changes cannot be determined, say so
instead of drafting a message.

## Choose the commit convention

Check the target project's `AGENTS.md` and follow its references to any
commit-message rules. Follow explicit project rules first. Apply the local
rules in this skill only where they do not conflict; for example, keep the
70-character body limit when the project does not specify a different rule.
Do not infer a binding rule from commit history alone.

When the project has no explicit commit-message convention, use
[Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/):

- Use `<type>[optional scope][!]: <summary>` as the title. Use `feat` for a
  new feature and `fix` for a bug fix. Other types, such as `docs`, `refactor`,
  and `test`, are allowed when they better describe the change.
- When present, put the scope in parentheses and name the affected part of
  the codebase. For dotfiles commits, use the project, tool, or extension
  the changes belong to as the scope, not `dotfiles`.
- Separate an optional body and any footers with blank lines. Mark a
  breaking change with `!` immediately before the colon, a
  `BREAKING CHANGE: <description>` footer, or both.

Examples for dotfiles changes affecting the `task-workflow` extension:

- `feat(task-workflow): align resumed sessions with task root`
- `fix(task-workflow): report the bumped extension version`

## Draft the message

Write the title and description in English. Keep the title concise, specific,
and preferably imperative. Explain the substantive changes and their purpose in
the description using short paragraphs or bullets.

Draft the description as continuous prose or bullets without manual line breaks,
then wrap it at word boundaries, filling lines as close to 70 characters as
practical. Each description line must contain no more than 70 characters,
excluding the line break. Prefer 55–70 characters for non-final lines; avoid
short fragments, isolated words, and breaks inside hyphenated terms. If a line
is under 45 characters and is not the final line, reflow or rephrase it with
adjacent text. After wrapping, check every line's character count and reread the
description for natural flow. Do not return it until it meets both the length
and readability requirements. The limit does not apply to the title.

Output the commit message as plain text. Put the title and every description line
at the left margin, with no leading spaces or tabs. Do not wrap the message in
Markdown code fences (including ` ```text `), a blockquote, or any other container.
Separate the title and description with one blank line.

Describe only changes supported by the supplied or inspected diff and relevant
context. Mention behavior changes and tests only when supported by evidence. Do
not invent motivation, implementation details, checks, or outcomes. Avoid
duplicating information between the title and description.

Return only the proposed title and description unless the user asks for
additional explanation. Do not create a commit or modify files unless explicitly
requested.
