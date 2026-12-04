# Validate SSH host names and preserve decimal ports

- **Date:** 2026-11-30
- **Type:** fix
- **Scope:** `library/machine`, `server`
- **PR:** [#1993](https://github.com/Prism-Shadow/penguin-harness/pull/1993)

[中文版](2026-11-30-ssh-host-validation.zh.md)

The Machines API rejected `%` in `HostName` to prevent OpenSSH token expansion, while continuing to accept plain IPv6 addresses and SSH aliases such as `build+lab`.

## Port input

The API accepted integers and decimal strings from 1 to 65535. Blank or omitted ports remained unset. Other values returned a 400 error naming the valid range.
