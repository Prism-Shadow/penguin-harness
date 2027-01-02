---
title: Network Report
description: What PenguinHarness sends over the network, when and to whom, read from the code and measured on a released version, with the script that repeats the measurement.
---

PenguinHarness runs on your own computer or server. This page lists every connection it opens, from two sources: the code, and a recording of everything version 0.2.23 sent during a session with planted marks.

The result:

- **Conversations and files go to the model service you choose.** In the recording, marks planted in the prompt, file names and file contents appeared in requests to that service and nowhere else. What you send to a model on your own machine stays there; a search or image tool can use another model.
- **Services you turn on receive what they need to work.** A connected chat app receives the replies, for example. They are listed [below](#connections-you-start).
- **An API key you enter goes to its own service**, and to a remote machine you add, so that the machine can use the model. Signing in to ModelScope is different: the PenguinHarness authorization service makes that key and renews it, so the key passes through it.
- **PenguinHarness has no telemetry**: no usage statistics, analytics or crash reports. Update checks and the plugin market download public files.
- **The desktop app makes two requests you may not expect.** Its update check carries a random installation ID, and on Windows and Linux its spell checker downloads a dictionary from Google. Neither contains your content. See [The desktop app](#the-desktop-app).

## Connections it opens by itself

These need no action beyond starting PenguinHarness or opening a page.

- **Release check.** When the Web App loads, the server asks `api.github.com` for the latest release, and keeps the answer for an hour. The `User-Agent` names the PenguinHarness version. Off: `PENGUIN_UPDATE_CHECK=off`.
- **Plugin market and App Center.** When you open either, the server downloads the public [plugin index](/plugins#where-plugins-come-from), the market list and their icons from GitHub (`github.com`, `raw.githubusercontent.com`, `release-assets.githubusercontent.com`). When GitHub is slow, it uses the mirrors `prism-shadow.github.io`, `fastly.jsdelivr.net` and `gh-proxy.com`. Off: empty **Plugin index** under **Settings › Plugins**, and set `PENGUIN_PLUGIN_MARKET=off`.
- **Account balance.** The **Models** page shows the [balance](/models#account-balances) of a TokenDance, Penguin Go or DeepSeek group that has a key, and a pinned balance is read every five minutes. The group's key goes to that provider. Off: unpin the balance, or remove the key.
- **Desktop app, updates.** After the start and then every 6 hours, the app asks GitHub and the project's download mirror on Alibaba Cloud OSS for the latest release, with a short speed test. The request carries a random installation ID. 0.2.23 has no setting for it.
- **Desktop app, dictionary.** On Windows and Linux, the first start downloads the spelling dictionary of the system language from `redirector.gvt1.com` and the `gvt1` host it names, both Google's. 0.2.23 has no setting for it.

Releases after 0.2.23 also ask the OSS mirror for the latest release when GitHub is slow or fails.

Every server you reach sees your IP address, as with any download.

### The desktop app

**The installation ID.** The update library, `electron-updater`, creates a random UUID for each installation, stores it in the file `.updaterId` in the app's user data folder, and sends it as the header `x-user-staging-id` with each update check. The library uses it for staged rollouts; PenguinHarness does not use it. The ID is not derived from your account, name or hardware, but it stays the same, so checks by one installation can be recognised. The download continues only after you ask for it.

**The dictionary.** Electron's spell checker downloads the dictionary once. The request names the language and the app and Chrome versions. The text you type is checked on your machine and is not sent.

Pull request [#2633](https://github.com/Prism-Shadow/penguin-harness/pull/2633) changes both, from the next release on: every installation sends the same fixed value instead of its own ID, dictionaries come from the project's own download server, and **Settings › General › Check for updates automatically** turns the update checks off.

## Connections you start

| Feature | What is sent, and to whom |
| --- | --- |
| A conversation | The [model service](/models) you chose receives the system prompt, your messages, the results of the agent's tools, including the parts of files it read, and your key. A Session ID marks requests that share a cache. The same model makes the title, from your first message |
| Web search, page reading, image, video and speech tools | The model service assigned to the tool receives the query, address, text or file the tool works on |
| [Remote control](/remote-control) through Telegram, Feishu or Lark, QQ or WeChat | The platform receives the agent's replies and the files it sends you |
| MCP servers | Each server you add receives what the agent passes to its tools |
| [Remote machines](/security#manage-remote-machines-over-ssh) | Your machine receives, over ssh, the conversation and the Project's model settings with their keys |
| Updating, with `penguin update` or the update button | GitHub or the project's OSS mirror receives a request for the release files |
| Installing a plugin | `registry.npmjs.org` or GitHub receives a request for the package; the mirrors `registry.npmmirror.com` and `gh-proxy.com` when those are slow |
| Connecting a provider, or the connection test | The provider receives the sign-in code or the key, and a short test message. The [ModelScope](/models#the-modelscope-group) sign-in goes through the PenguinHarness authorization service at `go.penguin.ooo`, which also renews the key |
| The [proxy](/settings#proxy-options) test | The model providers the test lists receive an empty request without a key |
| The [built-in browser](/builtin-browser) | The sites you or the agent open receive what any browser sends. The start page loads the icons of the sites it lists |

Three things can carry data further, because a model or a program decides where:

- **Commands the agent runs** can use the network like commands you run. The [approval mode](/concepts#approval-mode) decides which ones ask you first.
- **Images in replies** load from the address in the reply, straight from your browser. That site sees your IP address, and the address can contain text the model put there.
- **Plugins** run with the rights of the server. Install those you trust.

Two request headers are worth knowing. Requests to OpenRouter and TokenDance name PenguinHarness as the app that sends them, and requests to OpenCode carry the Session ID. [Penguin Go](/models#the-penguin-go-group) is a model service from the PenguinHarness team: if you choose it, your conversations go to it, as with any other model service.

## The measurement

The packages are those of release [0.2.23](https://github.com/Prism-Shadow/penguin-harness/releases/tag/v0.2.23), commit `548102bc9f69bc0e6e525324a0e2e3f0f932c905`. Their SHA-256 sums match the release's `SHA256SUMS`:

```
465d5eb2a4321fde4109e53f6a1d9ee36327df994e45f35cb405316daab8bb8e  penguin-linux-x64.tar.gz
b4b68a311d4098e1025957ba028ce6a865fe093c55da3158295d1a7724449db9  penguin-desktop-linux-x86_64.AppImage
```

Each run took place on January 2, 2027, on Linux, in a network of its own. Every address on the internet led to a recorder, which wrote down each DNS query, each connection and each packet, decrypted TLS, and passed the traffic on to the real host. The model was a stand-in service on the same machine, reached through the same recorder.

1. **A planted leak.** Before the app started, the script sent a mark out by HTTPS, compressed HTTPS, a DNS name and UDP. In every run, the recorder read the mark in all four; if one is missing, the script ends with an error.
2. **Start**, then 20 minutes without use.
3. **A conversation** in which the agent read a file, edited it, and ran `ls`, `git status` and `git log`.
4. **The plugin market**, the installation of a plugin, and a forced update check. With the browser open, also the other pages of the Web App and a reply that shows an image from `picture.example`.
5. **Idle** for another 20 minutes, then stop.

### Who the app connected to

**Server, with the Web App open in Chromium.** Without anyone using it, the server connected only to `api.github.com`, when the page loaded. In use, it connected to the model service, and to these hosts:

- plugin market: `github.com`, `prism-shadow.github.io`, `fastly.jsdelivr.net` and `gh-proxy.com`
- installing the plugin: `registry.npmjs.org`
- update check, when a page loaded and when forced: `api.github.com` and the OSS mirror

The image in the reply was requested by the browser from `picture.example` when the conversation was opened. The server did not connect there.

**Desktop app.** All connections it made without anyone using it fell in the first 40 seconds: the dictionary from Google, and the update checks at `api.github.com`, the OSS mirror and `github.com`. The remaining 19 minutes were silent. In use, it connected to the same hosts as the server, and to `release-assets.githubusercontent.com`, from which GitHub serves the files of a release.

**Server with the update check, the market list and the plugin index turned off.** It connected to the model service and to nothing else. This run had idle phases of 2 minutes and no browser.

After use, PenguinHarness opened no further connection in any of the three runs until it was stopped.

The Chromium of the first run also contacted Google on its own account, for its spelling dictionary, form suggestions and other browser services. These requests come from the browser, not from the Web App, and any Chromium makes them. One of its attempts, over HTTP/3 to `www.google.com`, is encrypted and could not be read.

### Where the marks were found

Marks are unique words, searched for as plain text, in UTF-16, hexadecimal, Base64 and percent encoding, reversed, as MD5, SHA-1 and SHA-256 hashes, and inside gzip and deflate data. The search covers requests, DNS names and the packets of other protocols.

| Mark | Found in requests to |
| --- | --- |
| Prompt, file name, folder name, file contents, Git author name and email | The model service |
| API key | The model service, in the `Authorization` header |
| Name of a file the agent did not open, Git remote address, Session title you set | Nowhere |

The Git author appears because the agent ran `git log`: what a command prints is part of the conversation.

## Limits

- The recording covers one release, on Linux. Windows and macOS were read in the code only, as were provider sign-in, tool models, chat apps, MCP servers and remote machines.
- A search for marks cannot find content that was encrypted before it was sent. The list of connections covers that gap: no request went to a host whose purpose is not listed here, and the requests by themselves are small and readable.
- The plugin in the run was one plugin. Others can open connections of their own.
- What a model service does with the conversations it receives is set by its own terms.

## Repeat it

The scripts are in [`scripts/network-report`](https://github.com/Prism-Shadow/penguin-harness/tree/main/scripts/network-report). They need Linux with user namespaces, Python 3 and OpenSSL, and no root access.

```bash
git clone --depth 1 https://github.com/Prism-Shadow/penguin-harness
cd penguin-harness
curl -LO https://github.com/Prism-Shadow/penguin-harness/releases/download/v0.2.23/penguin-linux-x64.tar.gz
sh scripts/network-report/run.sh /tmp/network-report penguin-linux-x64.tar.gz --idle 20
```

The script prints the summary. The decrypted requests are in `/tmp/network-report/record/sent`, one file per connection. The options for the Web App, the desktop app and a run with the checks turned off are at the top of `run.sh`.

If you find a connection this page does not list, please [open an issue](https://github.com/Prism-Shadow/penguin-harness/issues).
