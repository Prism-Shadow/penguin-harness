# DSH Computer Use

[中文版](https://github.com/Prism-Shadow/penguin-harness/blob/main/plugins/use-dsh-cua/README.zh.md)

Ask an Agent to read the number on an open Calculator window while you keep typing. DSH uses the app's accessibility tree and can return a screenshot of the selected window. Some apps require focus. The Agent should stop there and tell you what needs your attention.

## Set up the computer

Use a trusted personal Mac running macOS 14 or later, or a native Windows 11 x64 PC. The Agent controls the computer running its MCP server. Opening Penguin in a browser on another computer does not give it access to that computer. Linux and WSL cannot run this desktop driver.

1. Install [DeepSeek Harness and its dsh command](https://deepseek-harness.github.io/deepseek-harness/guide/computer-use-mcp). Check that `dsh --version` and `node --version` work in a new terminal. Use Node.js 24 or later as required by your DSH release. Restart Penguin after changing PATH.
2. On macOS, give **DSH Computer Use** Accessibility and Screen Recording access under **Privacy & Security**. Keep the desktop unlocked.
3. In **Plugins**, install **DSH Computer Use** on the Agent you want. Start a new chat and check that `dsh_cua` connects. A sandbox that blocks the helper or a missing native provider prevents desktop control.

## Approve an app

The computer displays a prompt for each requested app. Approve only an app you asked to use. Access includes reading its windows, capturing their contents and controlling the app for the rest of this connection. Avoid approving browsers or terminals with sensitive sessions open. A denial, timeout or unavailable prompt leaves the app inaccessible.

The plugin starts `dsh --profile cua-mcp` with an isolated temporary profile. It declines requests for system mouse and keyboard input. The Agent can read the API reference, run TypeScript against the DSH desktop API and reset the program. Reset clears variables and window handles. Disconnect the MCP server to end app grants. The separate Computer Use plugin keeps its own settings.
