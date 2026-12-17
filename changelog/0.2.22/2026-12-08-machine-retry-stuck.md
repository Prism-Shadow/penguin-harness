# A machine's retry row no longer says it is trying while nothing runs

- **Date:** 2026-12-08
- **Type:** fix
- **Scope:** `machine`, `server`, `web`
- **PR:** [#2085](https://github.com/Prism-Shadow/penguin-harness/pull/2085)

[中文版](2026-12-08-machine-retry-stuck.zh.md)

When a machine stopped answering, the retry row in a conversation could sit on "Reconnecting (attempt n/5)" for close to a minute while no attempt ran. This happened most often after the window had been in the background. The server held the due attempt back behind its own work: a stream that could not reach the machine kept asking for a reinstall-and-restart, and each one pushed the attempt back by another five seconds. A look at the machine while that work ran could also replace the attempt's timer with a short recheck that never re-armed it, which left the attempt to the once-a-minute look-over. The page also kept counting down to an attempt it had missed hearing about. Now each attempt starts when the row says it does. An attempt that hangs ends and counts as a failure. The page reads the machine list again when you come back to it.

## Details

- A reconnect attempt that is due cuts this server's own work on the machine instead of waiting for it to end. That work is the reinstall-and-restart a stream asks for when it cannot reach the machine, and the connection check. A person's job, the boot's hand-over and the attempt already under way still hold it back, and the server looks again every 5 seconds.
- An attempt that is not yet due keeps its timer when a look finds the machine busy. Before, the look swapped the timer for a 5-second recheck. When that recheck found the attempt still not due, nothing re-armed the timer, and the attempt waited for the next look-over, up to a minute late.
- An attempt that says nothing for 2 minutes is cut and counted as a failure: "it stopped answering". A settle's install and restart keep their own deadlines and are not timed twice.
- If an attempt has already run for 30 seconds, Retry cuts it without counting it and starts a new one at once. A press on a younger attempt still does nothing.
- Reading the machine list starts, before it answers, any attempt that should have begun more than 2 seconds ago. The server's timers can fall behind the clock after a laptop sleeps.
- The Web App reads the machine list again when the page is shown again, the window is focused, or the network comes back. A burst of these counts as one read. It also reads the list when this server's event stream answers `resync_required`, and once 3 seconds after a machine's next attempt time if no news has come.
