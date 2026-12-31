import type { Text } from "../src/types";

/**
 * What "Copy setup prompt" copies: the whole text, as it stands, in the page's language. It is
 * for any coding agent, in an empty folder. Steps and commands belong in the Skills it names;
 * a change here is proven by letting an agent follow it in an empty folder.
 */
export const setupPrompt: Text = {
  zh: `请帮我搭好 PenguinHarness 的开发环境，并走通第一次改动。

1. 在当前文件夹里克隆 https://github.com/Prism-Shadow/penguin-harness ，让它成为子文件夹 penguin-harness。
2. 读完 .agents/skills/penguin-harness-setup/SKILL.md，从第 1 步做到第 6 步，每步都做它写的检查。缺系统软件时，先问我再装。
3. 开发实例只用 Skill 里新建的临时数据目录。不要读写 ~/.penguin/data，也不要停掉我正在运行的 PenguinHarness。
4. 让开发实例继续运行，告诉我：页面地址、账号和密码、哪些检查通过了、第一次改动看到了什么、怎么停止它。

然后问我想贡献什么，并带我去对应的仓库（都在 https://github.com/Prism-Shadow 下），先读那里的 Skill 或指南：
- 产品本身：penguin-harness，.agents/skills/penguin-harness-dev；改界面再读 penguin-harness-frontend
- 新应用，或改进现有应用：penguin-harness-apps，.agents/skills/penguin-harness-apps-dev
- 上架一个插件：penguin-harness-plugins，skills/penguin-plugin-index
- 自进化工作台和算法：penguin-harness-rsi-platform，.agents/skills/penguin-harness-rsi-dev
- 接入新模型：model-message-stream-protocol，.agents/skills/mmsp-dev
- 评测题和实验结果：penguin-harness-benchmark，先读 penguin-harness-community 的 workflow/README.zh.md

动手前读该仓库的贡献指南；penguin-harness 的在 .github/CONTRIBUTING.zh.md。要修别人提的 issue，先请我在 issue 下留言。没有我的同意，不要提交、推送或开 PR。`,
  en: `Set up a PenguinHarness development environment for me and take a first change through it.

1. Clone https://github.com/Prism-Shadow/penguin-harness, as a subfolder penguin-harness of the current folder.
2. Read .agents/skills/penguin-harness-setup/SKILL.md to the end, then do its steps 1 to 6, with the check each step gives. If system software is missing, ask me before you install it.
3. Run the development instance only on the temporary data folder that Skill creates. Do not read or write ~/.penguin/data, and do not stop a PenguinHarness I have running.
4. Leave the development instance running and tell me: its address, the user name and password, which checks passed, what you saw of the first change, and how to stop it.

Then ask me what I want to contribute, take me to the right repository (all under https://github.com/Prism-Shadow), and read its Skill or guide first:
- The product itself: penguin-harness, .agents/skills/penguin-harness-dev; for the interface also penguin-harness-frontend
- A new app, or a better one: penguin-harness-apps, .agents/skills/penguin-harness-apps-dev
- Listing a plugin: penguin-harness-plugins, skills/penguin-plugin-index
- The Self-Evolution Workbench and its methods: penguin-harness-rsi-platform, .agents/skills/penguin-harness-rsi-dev
- Support for a new model: model-message-stream-protocol, .agents/skills/mmsp-dev
- Benchmarks and experiment results: penguin-harness-benchmark, starting with workflow/README.md in penguin-harness-community

Before changing anything, read that repository's contributing guide; for penguin-harness it is .github/CONTRIBUTING.md. To fix an issue somebody else opened, ask me to comment on it first. Do not commit, push or open a pull request without my consent.`,
};
