# The proxy's password is no longer shown in Settings

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/setting`

[中文版](2026-12-24-proxy-password-masked.zh.md)

When the proxy's address holds a password, Settings now shows dots in its place, as soon as the address is one with a password. Before, everybody who looked at the screen could read it.

## Details

- The rest of the address can be edited without typing the password again. Typing over the dots sets a new one; deleting one of them removes the password.
- The results of the reachability test stay when only the switch for the Agents' commands changes, since the test does not go that way.
