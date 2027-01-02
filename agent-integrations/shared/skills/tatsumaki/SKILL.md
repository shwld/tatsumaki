---
name: tatsumaki
description: Use when the user asks an agent to inspect, plan, or update tatsumaki stories, projects, work-items, project artifacts (built static sites published with tm artifact), or related tm CLI workflows. Prefer this skill for tatsumaki operations, story triage, work-item status checks, and safe agent use of tm.
---

# tatsumaki

Use this skill to operate tatsumaki as a product workflow, not as a generic shell-command cookbook. The official v1 operation surface is the `tm` CLI.

## Operating Context

- Treat tatsumaki work as story, project, and work-item management.
- Use `tm` for tatsumaki state. Do not use provider CLIs such as `gh issue view` as the source of truth for tatsumaki work-items.
- Prefer machine-readable output. Use `--json` for reads whenever the command supports it.
- Ask for explicit user confirmation before write operations, including creating, updating, moving, closing, or deleting stories and work-items. The only exception is in [Decisions](#decisions).

## Preflight

1. Confirm the CLI is installed:

```bash
tm --version
```

2. Confirm the target service configuration:

```bash
tm config show
```

3. Confirm authentication:

```bash
tm --json whoami
```

If `tm` is missing, tell the user that the supported install path is downloading the tarball and `sha256sums.txt` from the latest `cli-v*` GitHub Release, verifying the checksum, and extracting `tm`. Follow [apps/cli/README.md](https://github.com/shwld/tatsumaki/blob/main/apps/cli/README.md#download-github-releases) and ask before running it.

## Authentication

- `tm` authentication precedence is `TATSUMAKI_TOKEN` first, then the local credential store such as macOS Keychain.
- Do not ask the user to pass a token on every command.
- In sandboxed agents, Keychain access may require additional user approval even when the same `tm` command works in a normal terminal.
- If `tm --json whoami` fails in an agent sandbox, explain that the agent may not have credential-store access and ask the user whether to approve the command, run `tm login`, or provide a scoped `TATSUMAKI_TOKEN` for that session.

## Read Workflow

1. Identify the project or story scope from the user request.
2. Read tatsumaki state with `tm` and `--json` when available.
3. Summarize the relevant story, project, or work-item state without exposing tokens or credential details.
4. If the user asks for GitHub provider details, make clear whether that is supporting context or tatsumaki source-of-truth data.
5. When you mention a story in the conversation, link it with the `url` field of the story so the user can open it.

## Write Workflow

1. Show the intended tatsumaki target and mutation in plain language.
2. Ask for confirmation before running the write command, except for the writes that [Decisions](#decisions) allows.
3. Run the smallest `tm` command that performs the requested change.
4. Re-read with `tm --json` where possible and report the resulting state.

When you open a pull request for a story, link it with `tm story update --project <project> <story-number> --add-review-url <pull request URL>`. It can go in the same update as other changes to the story.

## Accepting Stories

A project can let only people accept its stories. Before you accept one, read the setting:

```bash
tm --json project get <project>
```

When `project.acceptancePolicy` is `humans_only`, move the story no further than `Delivered`, then stop and report that it is waiting for a person to accept it in the Web. Otherwise accepting follows the [Write Workflow](#write-workflow).

If an accept is refused for this reason, treat it the same way. The refusal is a 403: the API code is `ACCEPTANCE_REQUIRES_HUMAN`, but `tm` does not print the code and may only say `Unauthorized`. So when an accept fails like that, check `acceptancePolicy` before you treat it as a login problem. Do not retry it, and do not accept the story another way, such as through a browser or with different credentials.

## Decisions

A decision asks a person to choose something about a story. The person answers it as a form in the Web; an agent cannot answer one. Its status is `open`, `answered`, `acknowledged` (an agent received the answer), or `cancelled`.

Whenever work on a story waits for a person's answer, permission or action (such as setting a key or checking on a real device), register it as a decision, also when you ask them in a chat or on a card. A conversation where the answer comes at once and work does not stop needs none.

Once you are entrusted with the work (for example implementing a story), these writes are part of that work and need no confirmation, whether or not a person is talking with you: `decision request`, `decision ack`, `decision cancel`, and the story comments this section asks for. Every other write follows the [Write Workflow](#write-workflow).

### Start of work: collect answers first

Every time you start working, look for answers nobody has received yet. Skip this when you were only asked to read: acknowledging and commenting are writes.

```bash
tm --json decision list --project <project> --status answered
tm --json decision get --project <project> <number>
tm --json decision ack --project <project> <number> --revision <answer.revision>
tm --json story comment --project <project> <story-number> --body "Decision <number> answered: <summary>"
```

The list covers the whole project. While `hasMore` is true, list again with `--after <last number>`. Handle only the decisions on stories within the work you were entrusted with (all of them if that is the whole project), and leave the others unacknowledged: acknowledging one hides it from the agent that is waiting for it. For each one that is yours, read the answer with `get`, acknowledge it, record a summary of it as a story comment, and go back to that story. Pass the `answer.revision` you read to `ack`: a person can replace an answer until it is acknowledged, and the revision keeps you from missing the newer one.

### Requesting

- Do not request a decision for what you can look up, or for small, reversible choices (make them yourself and note them on the story).
- Never request a second one while the same story has an open decision. Check first. Put several things to confirm into one decision.
- Do not request one for acceptance: a `Delivered` story already shows that it waits.
- Put the question in one sentence, the background needed to answer in `--context` (Markdown), and the choices in the form.
- Everyone in the project can read decisions and story comments, and the question is also sent as a notification. Write only what they may read: never secrets, credentials or private answers; record a short result such as "the key is set" instead. An answer recorded in the project does not by itself permit what your own approval rules would not.

```bash
tm --json decision list --project <project> --status open
tm --json decision request --project <project> <story-number> \
  --question "<one sentence>" \
  --context "<what the person needs to know>" \
  --components '[{"type":"choice","id":"choice","label":"Choice","required":true,"options":[{"id":"a","label":"A","recommended":true},{"id":"b","label":"B"}]}]'
```

### Waiting

After requesting, stop working on that story, show that it is waiting with a story comment or its status, and move on to other work.

If you can resume yourself later, check the answer with `tm --json decision get --project <project> <number>` 5, 10, 30 and 60 minutes, then 2, 6 and 12 hours after requesting. Schedule the next check and end your turn instead of staying running to wait.

- Answered: acknowledge it, record a story comment, continue the story, and cancel the remaining checks.
- Cancelled: stop checking.
- No answer at 12 hours: stop checking. The next start of work collects a later answer.

If you cannot resume yourself, collect the answer the next time you start working. `tm decision wait --project <project> <number>` is for when a person is present and you were asked to wait.

### Withdrawing

When the situation changes and an answer is no longer needed, withdraw the decision instead of leaving it open.

If the person answers in the chat or on a card first, stop the scheduled checks and read the decision with `tm --json decision get` before you close it:

- `open`: cancel it and record the answer as a story comment. If the cancel result shows a different answer that arrived in between, ask the person which holds before you continue.
- `answered`: do not cancel it. When the two answers agree, acknowledge it and continue. When they differ, ask the person which holds.
- `acknowledged`: another run has received it, so do not do the work twice.

```bash
tm --json decision cancel --project <project> <number>
```

## Artifacts

An artifact is a project-scoped snapshot of a built static site that members view in tatsumaki. Only the CLI creates or changes one; the Web is read-only. Publishing is a write operation: confirm with the user first (see Write Workflow).

Build the site first; `tm` never builds or installs anything. The directory must contain `tatsumaki-artifact.json`:

```json
{ "schemaVersion": 1, "entrypoint": "index.html", "exclude": ["**/*.map"] }
```

- `entrypoint` is a `.html` file inside the directory and must not be excluded. `exclude` is optional globs.
- The CLI refuses the whole upload (it never skips silently) for `.git`, `.env*`, keys, certificates, credential-like files, symlinks, absolute or parent paths. Limits: 50 MiB in total, 25 MiB per file, 1,000 files.
- The page runs in an isolated sandbox: no network (`connect-src none`), cookies, storage, popups, downloads or clipboard. Use relative asset paths and hash routing (`#/route`) because each version is served under a token path; use no CDN, remote image or web font.

Commands (add `--json` for machine-readable output):

```bash
tm --json artifact create --project <project> --title "Release report" --path ./dist
tm --json artifact update <artifact-id> --project <project> --path ./dist --base-version <n>
tm --json artifact update <artifact-id> --project <project> --title "New title"
tm --json artifact get <artifact-id> --project <project> [--files]
tm --json artifact list --project <project> [--archived]
tm --json artifact versions <artifact-id> --project <project>
tm --json artifact download <artifact-id> --project <project> [--version <n>] --out ./empty-dir
tm --json artifact archive <artifact-id> --project <project>
tm --json artifact unarchive <artifact-id> --project <project>
```

- `create` returns the artifact ID, version and URLs. Share the fixed URL (it always shows the same content) or the latest URL.
- Re-sending an identical tree is a successful no-op that returns the existing latest version. Changing the title or archiving never creates a version.
- Updating a directory needs `--base-version`. If someone published first the command fails with a conflict; do not retry blindly. Download the latest, merge the change, and update again with the new base version. There is no force option and no rollback command: download the old version and update from it.
- `download` writes only into a directory that does not exist or is empty, and never overwrites files.
- API keys use the `artifact:read` and `artifact:write` scopes; a project member who is a viewer can read and download but not change.

## Boundary

Never work around a failed tatsumaki write by directly mutating provider state unless the user explicitly changes the task from tatsumaki work-item operation to provider maintenance.
