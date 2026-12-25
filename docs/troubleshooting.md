# Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Hooks do not fire | The folder is not trusted in your agent | Trust it, then check the `chain test` line of `ai-eng doctor` |
| A legitimate command was denied | No guard can tell your intent | A person adds an entry to `.ai-engineering/overrides.toml` naming the guard that refused, with a `reason` and an `until` date at most 30 days away (see [Exceptions](configuration.md#exceptions)), or changes the rule in a reviewed diff |
| `ai-eng: bun not found` | The launcher runs the source under Bun | Install Bun (>= 1.4.4) |
| `ai-eng.ps1 cannot be loaded` on Windows | npm wrote the `.ps1` again, and PowerShell's default policy refuses it | Run `ai-eng.cmd update` once: it removes that file |
| `ai-eng doctor` reports canon drift | The installed skills differ from this version's | Run `ai-eng update` |
| Claude Code refuses every tool call | The settings file was written by release 5.0 or 5.1, whose hook line says `onFailure: block`, and the guard cannot run: `ai-eng` is not on `PATH`, or it crashes | Run `npx ai-engineering@latest update`, or remove the ai-eng hook entries from `~/.claude/settings.json`; then the `kill test` row of `ai-eng doctor` reads `ok` |
| The agent is told "This action ran unchecked" | A guard crashed, or the host sent a call ai-eng cannot read. The action ran | Run `ai-eng doctor`. If it finds nothing, open an issue with the text of the note |
| You want no update notice | The notice is on by default | Set `AI_ENG_NO_UPDATE_NOTICES=1` |
| You want it gone | | Run `ai-eng uninstall`: it removes what it wrote and keeps your contract files |
