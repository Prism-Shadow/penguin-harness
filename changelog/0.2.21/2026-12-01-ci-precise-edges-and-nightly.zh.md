# CI 按精确读者检查一次改动，夜间运行保住完整的跨平台底线

- **Date:** 2026-12-01
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2010](https://github.com/Prism-Shadow/penguin-harness/pull/2010)

[English](2026-12-01-ci-precise-edges-and-nightly.md)

CI 的规划器把对插件与 library 包的一揽子假设换成每个被改文件的精确读者，pull request 只在输入对操作系统敏感时保留 macOS 与 Windows，新的夜间流水线每天跑一次完整的跨平台校验外加全部浏览器 e2e。

## 规划

- 插件的源码或构建变更会运行插件自己的套件与 server 的套件（registry 与 library 套件读取每个插件的源码与 manifest）；带 web 半的插件只从该半检查 Web App 的套件；goal 的 hooks 脚本在 core 下运行；agent-state-git 与 desktop 的套件一起跑，它的打包检查进 runtime 作业；插件的目录元数据（manifest、README、图标、Skill 文件、Workbench 包）检查 landing hub 与 server registry，不跑浏览器冒烟。目录 README 仍然不选任何作业。此前任何插件文件都选同一批宽泛读者。
- library 包按半切分：改一个包的 web 半只跑 web 一侧（Web App 套件与其消费方），改 server 半只跑 server 一侧（不拉 web 套件与浏览器冒烟），根 barrel、manifest 或两侧共读的模块检查两侧。server 半同样抵达每个非 web 子路径 export——后端包会 re-export 的那些。library 套件在独立的 Linux 分片里运行，选中的包超过四个时拆成两半。
- 安装器作业只在 CLI 直接改动与 CLI 重锁、lockfile、打包所用的打包脚本、下载页的来源规则、安装脚本时运行——不再为整个 npm 打包路径运行，也不再为只是传递依赖到 CLI 的包运行。
- live provider e2e（真调模型 API）在独立作业里运行，只在说到 provider 的 core 源码变化时跑；打包变化两者都不跑。
- pull request 只在操作系统敏感输入变化时保留 macOS 与 Windows：OS 耦合包自己的源码（core、cli、desktop、hmr、terminal 与 sandbox 库、sandbox 插件、agent-state-git）、OS 命名或 OS 分支的文件、lockfile 变化、安装器／运行时路径。`ci:full` 标签强制全量；push 到 main 对受影响包运行跨平台检查，release 与夜间运行保留完整的跨平台套件，作业摘要写明本次跑的方向。

## 夜间

- 新 workflow（`nightly.yml`）每天 19:00 UTC 运行：在默认分支最新提交上跑完整 CI（`full: true`），外加按四个分片跑完整的 mock-LLM 浏览器 e2e（浏览器下载与 server、Web App 的构建并行，与 browser-smoke 相同）。汇总作业把两半的结果写进运行摘要，任一失败则整个运行失败；手动触发可以指定 ref 并跳过 e2e 半。
