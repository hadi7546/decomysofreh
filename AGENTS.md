<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Codex orchestration

For complex development tasks, automatically use subagents for separable work.
Keep simple changes local. The lead (prefer GPT-6.3 Astra) owns architecture,
cross-cutting changes, difficult debugging, integration and final verification.

- Use `writing-plans` to define dependencies, acceptance criteria and checks.
- Use `dispatching-parallel-agents` for independent investigations, test
  analysis and reviews. Parallel edits require disjoint file ownership and
  agreed interfaces. Sequence dependent changes.
- Use `subagent-driven-development` for scoped implementation tasks. Give each
  agent its file scope, relevant context, expected result and verification
  command. Preserve concurrent edits. Check requirements and code quality
  before integrating. Only the lead delegates.
- Prefer lightweight workers. Use `gpt-6-luna` with high reasoning for narrow,
  repeatable checks and `gpt-6.2-sol` with medium reasoning for routine coding
  and tests. Use isolated context (`fork_turns: "none"`) for explicit model
  selection and pass relevant project instructions. If a model is unavailable
  or a task becomes ambiguous, return it to the lead.
- Inspect the combined diff and run relevant checks, including `npm run build`
  for app changes when feasible. Report any unverified behavior.

For homepage animation work, use lightweight subagents for independent motion
and mobile accessibility checks. Keep integration and visual verification with
the lead. Check touch, keyboard, reverse scroll and reduced motion.
