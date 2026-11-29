---
"@kenkaiiii/ggcoder": minor
---

ACP clients can now list and run a project's tasks natively. GG Coder advertises `agentCapabilities._meta.gg.tasks: 1`, answers `_gg/tasks` with the project's task list, and runs a task when a prompt carries `_meta.gg.taskRun: { id }`: it resets the context, marks the task in progress, emits `_gg/session_reset` with `task: { id, title }`, runs the task's prompt without Autopilot, then prunes done tasks. Goal sessions, and tasks that are missing, running or done, are refused with InvalidParams.
