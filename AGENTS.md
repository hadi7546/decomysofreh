<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## T3 Code orchestration

Use GPT-6.3 Astra with medium reasoning as the lead. Astra owns architecture,
acceptance criteria, cross-cutting changes, difficult debugging, high-risk
decisions, integration and final verification. Keep simple changes local.
For complex work, automatically delegate well-scoped tasks that can be
verified independently. Only the lead may delegate.

### Routing and cost controls

Use T3 `delegate_task` with provider `fx` and an explicit model from this table.
Choose the smallest sufficient worker for each task. Skip unnecessary stages.

| Task | T3 model slug |
| --- | --- |
| Discovery, sanitized logs, test reproduction, small fixes | `gateway:deepseek/deepseek-v4.1-flash-1214` |
| Implementation and tests with defined interfaces | `gateway:zai/glm-5.3` |
| Complex implementation or difficult independent review | `gateway:zai/glm-5.4` |

Before dispatch, confirm the parent is Astra Medium and the fx instance uses
a Token Pass-scoped key. Accept existing user confirmation or trusted
configuration. Never request or print the key. A Vercel sign-in or positive
balance alone does not establish a spending limit.

If the parent differs, the credential scope is uncertain, T3 delegation is
unavailable or the route cannot be pinned, stop before dispatch and report
the blocker. On quota, authorization or routing errors, stop and report the
failed route. Never retry automatically, switch to paid fallback, or substitute
native Codex or fx subagents, shell agents or another provider.

### Planning and execution

- Use `writing-plans` to identify dependencies, acceptance criteria and checks.
- Use `dispatching-parallel-agents` to separate independent investigations,
  test analysis and reviews. Prefer one worker. Run at most two at a time,
  only for independent tasks. Keep reviews read-only.
- Use `subagent-driven-development` for scoped implementation and review.
  Apply these skills through T3 only. Ignore any conflicting native agent,
  model-selection or fan-out defaults.
- Agree on interfaces before parallel edits. Give each editor a separate
  isolated T3 worktree and disjoint file ownership. Serialize overlapping
  or dependent edits and any edits that cannot be isolated.
- Give each worker a goal, owned paths, exclusions, relevant project rules,
  sanitized context, acceptance criteria and a targeted verification command.
  Include the Next.js documentation requirement for every coding task.
  Never share secrets or production data.

Include these constraints in every worker brief:

> Stay within scope and preserve concurrent edits. Do not delegate, change
> credentials, access secrets or production data, deploy, push or run
> destructive commands. Return ambiguous decisions and blockers to Astra.
> In at most 300 words, report findings and changed files with file:line
> references where applicable, tests run and results or reasons skipped,
> and remaining risks or blockers.

### Integration and verification

Inspect each targeted diff and verify important findings against the code.
Check requirements and code quality before integrating. Avoid repeating a
worker's investigation. Inspect the combined diff, run relevant checks and
include `npm run build` for app changes when feasible. Report failed checks,
unverified behavior and any routing failures. Do not deploy, push or run
destructive commands.

For homepage animation work, use DeepSeek for independent motion and mobile
accessibility checks when delegation is warranted. Astra owns integration
and visual verification. Check touch, keyboard navigation, reverse scrolling
and reduced motion. Distinguish observed browser behavior from static review.
