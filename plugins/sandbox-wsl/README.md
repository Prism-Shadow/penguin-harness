# @penguinharness/sandbox-wsl

A Windows sandbox backend for PenguinHarness. Each agent command runs in a dedicated WSL2 distro (Ubuntu by default), as an unprivileged account, under [bubblewrap](https://github.com/containers/bubblewrap).

| Dimension  | How                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------ |
| fs-write   | The distro is read-only; the Workspace is bound read-write (or read-only) at its /mnt path, and under `workspace-write` so are the policy's `writableRoots` (the Session's scratchpad) |
| network    | `network: "none"` runs the command in an empty network namespace; `"local"` is not supported |
| mask-paths | A tmpfs over a directory, `/dev/null` over a file                                          |
| closed-temp | `/tmp` gets a private tmpfs only when the policy grants temp; otherwise it stays read-only |

Other Windows drives are hidden from a confined command unless **Show Windows drives read-only** is on. The mount that hides them is remounted read-only after the Workspace is bound, so a write to a path outside the Workspace is refused rather than landing in a tmpfs that vanishes with the command.

WSL keeps the generated `resolv.conf` outside the distro's root, at `/mnt/wsl/resolv.conf` or `/run/resolvconf/resolv.conf`, and `/etc/resolv.conf` is a symlink to it. Both are bound back read-only, or covering those directories would leave a reachable network where no host name resolves.

## Setup

Everything happens on the WSL card under **Settings → Plugins → Agent Sandbox**, with its progress shown there:

1. **Install WSL**: raises the Windows consent prompt for `setup/install-wsl.ps1`, which runs `wsl --install --no-distribution`. Some machines need a restart afterwards. This is the only step that needs an administrator.
2. **Initialize sandbox distro**: downloads the base rootfs (checked against its published sha256), imports it as its own distro, installs bubblewrap and the **Packages** list, creates the `penguin` account, and switches Windows interop off.
3. **Check confinement**: runs real commands through the sandbox and lists what passed.

State lives in `%LOCALAPPDATA%\penguin\sandbox-wsl` (`state.json`, the downloaded rootfs, the distro's disk).

## Why interop is switched off

With interop on, a Windows program started inside bwrap is an ordinary host process. It escapes every namespace: in a measured run it wrote to the Windows disk and reached the internet with the network cut. The distro's `/etc/wsl.conf` disables interop, the sandbox also hides `/run` where WSL keeps its interop sockets, and the check verifies both.

## The base Linux

| Base | Download | Unpacked | Note |
| --- | --- | --- | --- |
| Ubuntu 24.04 LTS (default) | 29 MB | 84 MB | glibc: what prebuilt binaries, native npm modules and pip wheels expect |
| Alpine | 3.5 MB | 8.7 MB | musl: much smaller, and some prebuilt binaries and wheels do not run |

Nothing needs to be set where the distributions' own sites cannot be reached. The rootfs and its checksum come from cdimage.ubuntu.com or dl-cdn.alpinelinux.org, and from the [TUNA](https://mirrors.tuna.tsinghua.edu.cn/) mirror when that site fails or goes silent. The packages come from the official archive, then from TUNA. An address in the **Package mirror** setting is the only one the packages are fetched from. For Ubuntu use an `http://` address: the base rootfs has no CA certificates yet, and apt checks the packages' signatures itself.

## Limits

- Commands run in Linux, not Git Bash. Windows toolchains cannot run confined; add Linux ones through **Packages** (for example `nodejs`, `npm`, `python3`).
- A Windows path in a command means nothing inside the distro. The Workspace is at `/mnt/<drive>/…`.
- A Workspace on a network share has no path inside the distro and cannot be confined.
- Hook scripts, Goal mode's included, do not run under this backend: a hook script lives on the Windows host, and neither its path nor the host paths it is given exist inside the distro. The backend refuses them, and the hook fails rather than running unconfined; a Session that needs hooks needs full access. The same holds for an MCP Server started with the harness's own runtime.
- The Workspace is bound at its own path, so the empty directory chain above it (`/mnt/c/Users/…`) is visible even though every other drive is hidden.
