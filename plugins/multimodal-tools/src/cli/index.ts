/**
 * `penguin tools …` — this plugin's client-side CLI module (`./cli`), compiled into the CLI
 * (`ShippedCommandsModule.commands`). Each command runs in the CLI process and talks to the
 * server's `/api/projects/:projectId/multimodal-tools` HTTP routes.
 */
import { Bind, Component } from "@prismshadow/penguin-core/plugin";
import type { CliCommandCode, CliCommandSummary, CliModule } from "@prismshadow/penguin-core/cli";
import type { CliHostMessages } from "@prismshadow/penguin-library-cli";
import table from "../../cli-ifaces.json" with { type: "json" };
import {
  cancelCliCommand,
  listCliCommand,
  operationCliCommand,
  statusCliCommand,
} from "./tools.js";

@Component({
  contributes: {
    "ShippedCommandsModule.commands": [
      {
        id: "multimodal-tools.cli.tools",
        key: "tools",
        summary: {
          en: "Generate text, images, video and speech, read images and recordings, and search or fetch the web",
          zh: "生成文本、图片、视频与语音，读取图片与录音，以及搜索或抓取网页",
        } satisfies CliCommandSummary,
      },
      {
        id: "multimodal-tools.cli.t2t",
        key: "tools.t2t",
        summary: {
          en: "Generate text with the Project's text generation model",
          zh: "用项目的文本生成模型生成文字",
        } satisfies CliCommandSummary,
      },
      {
        id: "multimodal-tools.cli.i2t",
        key: "tools.i2t",
        summary: {
          en: "Read a local image with the Project's vision model",
          zh: "用项目的视觉模型读取本地图片",
        } satisfies CliCommandSummary,
      },
      {
        id: "multimodal-tools.cli.search",
        key: "tools.search",
        summary: {
          en: "Search the web with the Project's search model",
          zh: "用项目的搜索模型搜索网页",
        } satisfies CliCommandSummary,
      },
      {
        id: "multimodal-tools.cli.fetch",
        key: "tools.fetch",
        summary: {
          en: "Fetch a web page with the Project's fetch model",
          zh: "用项目的网页读取模型读取网页",
        } satisfies CliCommandSummary,
      },
      {
        id: "multimodal-tools.cli.t2i",
        key: "tools.t2i",
        summary: {
          en: "Generate an image with the Project's image model, optionally from reference images",
          zh: "用项目的图像模型生成图片，可附参考图",
        } satisfies CliCommandSummary,
      },
      {
        id: "multimodal-tools.cli.t2v",
        key: "tools.t2v",
        summary: {
          en: "Generate a video with the Project's video model, optionally from reference images",
          zh: "用项目的视频模型生成视频，可附参考图",
        } satisfies CliCommandSummary,
      },
      {
        id: "multimodal-tools.cli.t2s",
        key: "tools.t2s",
        summary: {
          en: "Synthesize speech with the Project's speech model",
          zh: "用项目的语音合成模型合成语音",
        } satisfies CliCommandSummary,
      },
      {
        id: "multimodal-tools.cli.s2t",
        key: "tools.s2t",
        summary: {
          en: "Transcribe a local recording with the Project's speech recognition model",
          zh: "用项目的语音识别模型转写本地录音",
        } satisfies CliCommandSummary,
      },
      {
        id: "multimodal-tools.cli.list",
        key: "tools.list",
        summary: {
          en: "List the tools and the model each runs on in this Project",
          zh: "列出各工具及其在本项目中使用的模型",
        } satisfies CliCommandSummary,
      },
      {
        id: "multimodal-tools.cli.status",
        key: "tools.status",
        summary: {
          en: "Show a run of this Session, and save its files",
          zh: "查看本会话的任务，并保存其文件",
        } satisfies CliCommandSummary,
      },
      {
        id: "multimodal-tools.cli.cancel",
        key: "tools.cancel",
        summary: {
          en: "Stop a run of this Session",
          zh: "停止本会话的任务",
        } satisfies CliCommandSummary,
      },
    ],
  },
})
export class MultimodalToolCliCommands {
  @Bind("multimodal-tools.cli.tools") toolsCli!: CliCommandCode<CliHostMessages>;
  @Bind("multimodal-tools.cli.t2t") t2tCli!: CliCommandCode<CliHostMessages>;
  @Bind("multimodal-tools.cli.i2t") i2tCli!: CliCommandCode<CliHostMessages>;
  @Bind("multimodal-tools.cli.search") searchCli!: CliCommandCode<CliHostMessages>;
  @Bind("multimodal-tools.cli.fetch") fetchCli!: CliCommandCode<CliHostMessages>;
  @Bind("multimodal-tools.cli.t2i") t2iCli!: CliCommandCode<CliHostMessages>;
  @Bind("multimodal-tools.cli.t2v") t2vCli!: CliCommandCode<CliHostMessages>;
  @Bind("multimodal-tools.cli.t2s") t2sCli!: CliCommandCode<CliHostMessages>;
  @Bind("multimodal-tools.cli.s2t") s2tCli!: CliCommandCode<CliHostMessages>;
  @Bind("multimodal-tools.cli.list") listCli!: CliCommandCode<CliHostMessages>;
  @Bind("multimodal-tools.cli.status") statusCli!: CliCommandCode<CliHostMessages>;
  @Bind("multimodal-tools.cli.cancel") cancelCli!: CliCommandCode<CliHostMessages>;

  setup() {
    this.toolsCli = { register: () => {} };
    this.t2tCli = operationCliCommand("t2t");
    this.i2tCli = operationCliCommand("i2t");
    this.searchCli = operationCliCommand("search");
    this.fetchCli = operationCliCommand("fetch");
    this.t2iCli = operationCliCommand("t2i");
    this.t2vCli = operationCliCommand("t2v");
    this.t2sCli = operationCliCommand("t2s");
    this.s2tCli = operationCliCommand("s2t");
    this.listCli = listCliCommand();
    this.statusCli = statusCliCommand();
    this.cancelCli = cancelCliCommand();
  }
}

const multimodalToolsCliModule = {
  modules: [MultimodalToolCliCommands],
  ifaces: table,
} satisfies CliModule;

export default multimodalToolsCliModule;
