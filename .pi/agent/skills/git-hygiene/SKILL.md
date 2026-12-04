---
name: git-hygiene
description: Check configured projects for uncommitted work and commits not pushed to or pulled from their upstream. Use when the user asks whether they forgot to commit, push, or pull.
---

# Git hygiene check

When the user asks whether they forgot to commit, push, or pull, inspect the configured repositories
below and report actionable findings. Never stage, commit, stash, reset, checkout, pull, or push.
Fetching is allowed to refresh remote-tracking refs so pull status is current; it does not integrate
changes into the working tree.

## Configured projects

### Projects

1. `~/Projects/nvim/pi-nvim` — ordinary Git repository.
2. `~/Projects/agent-knowledge` — shared knowledge-base rules, policies, and skills.
3. `~/Projects/pi-nyathing` — ordinary Git repository.
4. `~/.pi/agent/knowledge/projects/dash` — DaSH knowledge articles in a separate Git repository.

Check the two knowledge repositories independently. The `knowledge/` container is not itself
a Git repository, and `~/Projects/dash` is the source-code checkout, not the knowledge
repository. Check the shared rules and policies in `~/Projects/agent-knowledge`, not through
the installed symlinks.

### Dotfiles

Check `~/.pi/agent/` for tracked Pi configuration and skills. Use both Git options:

```sh
git --git-dir="$HOME/.git_dot/" --work-tree="$HOME" ...
```


## Checks

For each ordinary repository, run read-only status checks from its path. Include branch/upstream
information, tracked changes, staged changes, and untracked files. If there is an upstream, fetch
its remote before comparing commits. Determine local commits not pushed using the branch's upstream
(for example, `git log @{upstream}..HEAD`), and upstream commits not integrated locally (for example,
`git log HEAD..@{upstream}`). If there is no upstream, say so rather than guessing. If fetching
fails or the upstream is unavailable, report that the comparison could not be refreshed and may rely
on stale remote-tracking data.

For dotfiles, use the explicit `--git-dir` and `--work-tree` options on every Git command. The
work tree is `$HOME`, so never run an unrestricted `git status` or other command that scans the
entire work tree. Limit working-tree commands to the configured scope using a top-anchored pathspec,
which is relative to the work-tree root regardless of the shell's current directory:

```sh
git --git-dir="$HOME/.git_dot/" --work-tree="$HOME" status --short --branch --untracked-files=all -- ':(top).pi/agent/'
```

This status command checks staged, unstaged, and non-ignored untracked files in that scope.
For commit/upstream comparisons, fetch the configured upstream using the explicit `--git-dir` and
`--work-tree` options, then use revision-only commands that do not scan the work tree. Check both
local commits not pushed and upstream commits not integrated locally as described above. Follow
ignore rules naturally: use Git status behavior that respects `.gitignore` and do not report ignored
files. Never stage or otherwise add anything in the dotfiles repository.

Use quoted paths and NUL-safe Git options when practical. If a configured path does not exist, Git
fails, or repository state cannot be determined, report the error for that path and continue with
the other checks.

## Report

Summarize by project with separate headings or labels for:

- uncommitted changes (staged and unstaged);
- non-ignored untracked files: list every current path explicitly; never refer to a list from a
  previous response or say only that Git showed them;
- local commits not on the upstream;
- upstream commits not integrated locally (potentially not yet pulled);
- fetch failures / stale remote-tracking limitation.

Use only results from the current inspection. Include the complete current list of untracked paths
in the response, even if the same paths were reported before. Clearly distinguish 'nothing found'
from 'unable to check'. Keep other details concise. Make no changes after the inspection.
