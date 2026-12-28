# 数据兼容

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `library/project`, `server`
- **PR:** [#2132](https://github.com/Prism-Shadow/penguin-harness/pull/2132), [#2161](https://github.com/Prism-Shadow/penguin-harness/pull/2161)
- **Issue:** [#2122](https://github.com/Prism-Shadow/penguin-harness/issues/2122)

[English](2026-12-11-backward-compatibility.md)

## 缺少模型自身输出上限的模型条目

模型条目新增了 `max_output_tokens`，即模型自身的输出上限，每次请求都不会超过它（见[输出上限提高到 128000](2026-12-10-max-output-128k.zh.md)）。此版本之前创建的 Project 中，内置条目没有这个字段。App 启动时，每个 Project 执行一次：与内置模型目录中某个条目匹配、缺少该字段、且目录条目写明了上限的模型条目，会补上目录中的值。条目上已有的值，以及目录未列出的条目（你自己添加的模型）都保持不变。服务端的 `project_data_migrations` 记录表会把该 Project 记为已完成（`2026-12-11-max-output-tokens`），此后不再对它执行，你之后删除的值也不会被写回。写入失败时，下次启动会重试。此版本创建的 Project 在创建时即记为已完成。只经 CLI 或 SDK 读取的文件，会在下一次有服务端在其数据根上启动时迁移。

无需任何操作。

#### 保留期限

保留到 1.0。准备 1.0 的人负责删除 `library/project/src/max-output-tokens-migration.ts`、它在 `ProjectConfigService.migrateStoredConfigs` 中的调用与 `dataMigrations` 字段、服务端 `ProjectServiceProvider` 中 `MAX_OUTPUT_TOKENS_MIGRATION` 那一行，以及 `library/project/test/max-output-tokens-migration.test.ts`。

## 仍为上一版目录预置值的图片输入标记

[图像与视频生成支持参考图](2026-12-11-image-generation-references.zh.md)把五个图像模型标为支持图片输入：OpenAI 的 GPT Image 2.5 Flare，以及 OpenRouter 的 Nano Banana 3、Nano Banana 2.1、Seedream 5.0 Flash 与 Seedream 5.5。此版本之前创建的 Project 中，这些内置条目可能仍保存着上一版目录预置的 `vision = false`，保持原样时会拒绝所有参考图。App 启动时，每个 Project 执行一次：这类条目去掉该标记（当前目录为支持图片输入的模型不写这个字段），条目的其余字段保持不变。保存 `vision = true` 或没有该字段的条目、自定义条目以及其他内置条目都保持不变。服务端的 `project_data_migrations` 记录表会把该 Project 记为已完成（`2026-12-11-image-input-flags`），它排在 [#2105](https://github.com/Prism-Shadow/penguin-harness/pull/2105) 的预置价格迁移之后、上文的输出上限迁移之前，每个迁移都基于前一个写入的结果；此后不再对该 Project 执行，你之后再关闭的图片输入会一直保持关闭。无法解析的文件或写入失败，会在下次启动时重试。此版本创建的 Project 在创建时即记为已完成。只经 CLI 或 SDK 读取的文件，会在下一次有服务端在其数据根上启动时迁移。

无需操作。若曾有意为这些条目设置 `vision = false`，迁移后再设置一次即可，之后会一直保留。

#### 保留期限

保留到 1.0。负责 1.0 发布准备的人移除 `library/project/src/image-input-migration.ts` 及其测试（`library/project/test/image-input-migration.test.ts`、`packages/server/test/image-input-migration.test.ts`），它在 `ProjectConfigService.migrateStoredConfigs` 中的条目，以及服务端 `ProjectServiceProvider` 中的 `IMAGE_INPUT_MIGRATION` 那一行。

## 旧版安装器中断后留下的文件

安装器（[中断后重跑](2026-12-11-installer-resume.zh.md)）会先收尾被中途杀掉的运行。它遇到的东西里，有两类是本版本之前的安装器留下的：

- **`TMPDIR` 或 `/tmp` 下的工作目录。** 0.2.22 及更早的安装器在 `mktemp -d`（`tmp.*`）里解包，机器安装把发布包携带到那里的 `penguin-release.*`。被杀的运行会留下它们，`/tmp` 为 tmpfs 时它们一直占用内存，直到重启。只有属于运行安装器的用户、只含这类运行写入的文件、且一小时内没有改动的目录才会被删除（旧版安装器不加锁，无从询问）。`install.ps1` 同样处理进程已不在的 `%TEMP%\penguin-install-<pid>`。
- **没有日志的交换备份。** 旧版安装器在目录交换中途被杀，会留下不含 `.swap-journal` 的 `.old.<pid>/`。新安装器此时只补回缺失的程序目录，从不替换已存在的目录，因为分不清哪些已经换过。

无需操作：重新运行安装器即可处理两者。

#### 保留期限

保留到 1.0。准备 1.0 的人删除 `TMPDIR` / `/tmp` 清理（`install.sh` 中的 `is_stale_legacy_work_dir` 及其在 `sweep_stale_work` 里的循环；`install.ps1` 中 `Remove-StaleInstallWork` 的 `%TEMP%` 部分）、`recover_interrupted_swaps` / `Restore-InterruptedSwaps` 中无日志的分支，以及 `scripts/test-installer.sh` 里对应的用例。
