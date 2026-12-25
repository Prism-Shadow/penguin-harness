/**
 * @penguinharness/multimodal-tools — the Project's models as tools an Agent and the Web App call:
 * text generation, image understanding, web search, page fetching, image, video and speech
 * generation, and speech recognition, plus transcript editing for dictation.
 *
 * A plugin package over three platform primitives, nothing of it in the platform:
 *
 *   ToolModelBindingsProvider.bindings   one binding per operation (a `[tools]` key of the
 *                                        Project config), each judging which models can serve it
 *                                        (accepts.ts); image understanding reads the vision model
 *   ProjectModelRequests                 every model request, with its usage recorded under the
 *                                        purpose `@penguinharness/multimodal-tools:<operation>`
 *   ShippedCommandsModule.commands       `penguin tools …`, client-side CLI commands calling
 *                                        this plugin's HTTP routes (`./cli`)
 *   HttpModule.routes                    the plugin's HTTP routes (routes.ts), shared by Web App and CLI
 *
 * Results belong to Sessions and live in the Project directory (store.ts), swept once their
 * Session is gone. The card's `preinstall: true` makes the server module run for every Project, and
 * each binding names the request the models page's connection test sends (test-requests.ts).
 */
import { Bind, Component, Use } from "@prismshadow/penguin-core/plugin";
import type { ClassCtx, Plugin } from "@prismshadow/penguin-core/plugin";
import type { Hono } from "hono";
import { bindingCode, type BindingCode } from "./accepts.js";
import {
  DataLayout,
  ModelBindings,
  ModelRequests,
  ProjectAccess,
  ProjectModels,
  SessionLookup,
} from "./host.js";
import { toolRoutes, type RouteEnv } from "./routes.js";
import { busySessions } from "./runs.js";
import { ToolStore } from "./store.js";
import { Tools } from "./tools.js";

/** How often the folders of Sessions that are gone are removed. */
const SWEEP_EVERY_MS = 24 * 60 * 60 * 1000;

/**
 * The card, the Skills, the bindings, and the sweep of the folders whose Session is gone (at boot
 * and once a day).
 */
@Component({
  contributes: {
    "PluginLibraryModule.docs": [{ id: "multimodal-tools.docs", path: "docs" }],
    "DocsModule.entries": [{ id: "multimodal-tools.server.docs", path: "docs" }],
    "PluginLibraryModule.cards": [
      {
        id: "multimodal-tools.card",
        title: "Multimodal tools",
        titleZh: "多模态工具",
        descriptionZh:
          "用项目绑定的模型生成文字、理解图片、搜索与读取网页、生成图像、视频和语音，以及转写录音；Agent 经 penguin tools 使用，生成的文件随会话保存。deep-research 技能在搜索与读取之上深入调研一个问题，写出附来源的报告。",
        shortDescription:
          "Generate text, read images, search and read the web, research a question in depth with cited sources, create images, video and speech, or transcribe recordings with the Project's models.",
        shortDescriptionZh:
          "用项目的模型生成文字、理解图片、搜索和读取网页、深入调研并附来源、生成图像视频和语音或转写录音。",
        category: "office-productivity",
        icon: "icon.svg",
        preinstall: true,
        quickStart: {
          prompt: "Create a square illustration of a penguin reading under a desk lamp.",
          promptZh: "生成一张方形插画，画一只在台灯下读书的企鹅。",
          skills: ["multimodal-tools"],
        },
      },
    ],
    "PluginLibraryModule.skills": [
      {
        id: "multimodal-tools.skill.main",
        name: "multimodal-tools",
        path: "skills/multimodal-tools",
      },
      {
        id: "multimodal-tools.skill.deep-research",
        name: "deep-research",
        path: "skills/deep-research",
      },
    ],
    "PluginLibraryModule.workbenches": [
      { id: "multimodal-tools.workbench.images", name: "images", path: "workbenches/images" },
    ],
    "ToolModelBindingsProvider.bindings": [
      {
        id: "multimodal-tools.binding.t2t",
        key: "t2t",
        title: { en: "Text generation", zh: "文本生成" },
      },
      {
        id: "multimodal-tools.binding.search",
        key: "search",
        title: { en: "Web search", zh: "网页搜索" },
      },
      {
        id: "multimodal-tools.binding.fetch",
        key: "fetch",
        title: { en: "Fetch a web page", zh: "读取网页" },
      },
      {
        id: "multimodal-tools.binding.t2i",
        key: "t2i",
        title: { en: "Image generation", zh: "图像生成" },
      },
      {
        id: "multimodal-tools.binding.t2v",
        key: "t2v",
        title: { en: "Video generation", zh: "视频生成" },
      },
      {
        id: "multimodal-tools.binding.t2s",
        key: "t2s",
        title: { en: "Speech synthesis", zh: "语音合成" },
      },
      {
        id: "multimodal-tools.binding.s2t",
        key: "s2t",
        title: { en: "Speech recognition", zh: "语音识别" },
      },
    ],
  },
})
export class MultimodalTools {
  @Use() private readonly layout!: DataLayout;
  @Use() private readonly sessions!: SessionLookup;
  @Bind("multimodal-tools.binding.t2t") t2tBinding!: BindingCode;
  @Bind("multimodal-tools.binding.search") searchBinding!: BindingCode;
  @Bind("multimodal-tools.binding.fetch") fetchBinding!: BindingCode;
  @Bind("multimodal-tools.binding.t2i") t2iBinding!: BindingCode;
  @Bind("multimodal-tools.binding.t2v") t2vBinding!: BindingCode;
  @Bind("multimodal-tools.binding.t2s") t2sBinding!: BindingCode;
  @Bind("multimodal-tools.binding.s2t") s2tBinding!: BindingCode;

  setup(ctx: ClassCtx) {
    this.t2tBinding = bindingCode("t2t");
    this.searchBinding = bindingCode("search");
    this.fetchBinding = bindingCode("fetch");
    this.t2iBinding = bindingCode("t2i");
    this.t2vBinding = bindingCode("t2v");
    this.t2sBinding = bindingCode("t2s");
    this.s2tBinding = bindingCode("s2t");
    const root = this.layout.projectsDir();
    const sessions = this.sessions;
    const sweep = () => {
      // A Session still running a tool keeps its folder until the next sweep.
      void sweepGone(root, sessions).catch((err: unknown) => {
        console.error(
          `[multimodal-tools] sweep failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    };
    sweep();
    const timer = setInterval(sweep, SWEEP_EVERY_MS);
    timer.unref();
    ctx.effect(() => clearInterval(timer));
  }
}

/** Removes the stored results of every Session that no longer exists in its Project. */
async function sweepGone(root: string, sessions: SessionLookup): Promise<void> {
  await new ToolStore(root).sweep(
    (projectId, sessionId) => sessions.findById(sessionId)?.projectId === projectId,
    busySessions(),
  );
}

/** The plugin's HTTP routes: runs, a Session's generated files, transcript editing, read-aloud. */
@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "multimodal-tools.routes",
        prefix: "/api/projects/:projectId/multimodal-tools",
        auth: "user",
        order: 300,
      },
    ],
  },
})
export class MultimodalToolRoutes {
  @Use() private readonly requests!: ModelRequests;
  @Use() private readonly bindings!: ModelBindings;
  @Use() private readonly models!: ProjectModels;
  @Use() private readonly layout!: DataLayout;
  @Use() private readonly access!: ProjectAccess;
  @Use() private readonly sessions!: SessionLookup;
  @Bind("multimodal-tools.routes") routes!: Hono<RouteEnv>;

  setup() {
    const tools = new Tools({
      requests: this.requests,
      bindings: this.bindings,
      models: this.models,
      root: this.layout.projectsDir(),
    });
    this.routes = toolRoutes({ tools: () => tools, access: this.access, sessions: this.sessions });
  }
}

const plugin: Plugin = { modules: [MultimodalTools, MultimodalToolRoutes] };
export default plugin;
