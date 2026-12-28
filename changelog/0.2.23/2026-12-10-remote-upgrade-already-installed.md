# Upgrading a machine whose disk already has the build restarts it instead of re-sending the build

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `library/machine`, `server`
- **PR:** [#2124](https://github.com/Prism-Shadow/penguin-harness/pull/2124)
- **Issue:** penguin-harness-llm-dev [#8](https://github.com/Prism-Shadow/penguin-harness-llm-dev/issues/8)

[中文版](2026-12-10-remote-upgrade-already-installed.zh.md)

On the Machines page, Upgrade now (and Update or Use) on a machine whose disk already holds this server's release and pushed build no longer sends anything over the link. The install asks the machine's server, through the runtime handshake, which build its process runs. If it already runs this build, or no server is running, nothing is done. Otherwise the server is stopped and started again, and the handshake is asked once more. If the restarted server still answers another build, the job stops at Restart its server, says the machine's runtime could not start this build, and offers installing anyway. Before, the job re-uploaded the whole build (100 MB or more) to `/api/hmr/upgrade`, and over a slow jump-host tunnel the machine answered 408.

## Details

- When a machine kept connected answers another build in the handshake but its disk already carries this server's build, it is restarted and nothing is installed. If the restarted process still answers another build, it is force-installed and restarted as before.
- A reconnect's reinstall may now take its fixed 10 minutes plus the time the pushed state it copies takes at 32 KB/s, the same rate the installer sizes its own transfers for. Before, the fixed 10 minutes ran out while a slow install was still sending. The install landed afterwards, and nothing restarted the server onto it.
- The server allows a request two hours to arrive in full, headers and body, instead of Node's default five minutes, so a hot update sent over a slow link is not answered with 408 halfway through. Headers keep Node's shorter `headersTimeout`. A machine applies this limit only once it runs a build that has it.
