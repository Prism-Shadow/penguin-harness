/**
 * Domain TestEnricher for `library/messaging`.
 *
 * Contributes the real messaging store/schema modules and the six IM SDK/transport
 * system-edge replacements lifted from `packages/server/test/helpers.ts`.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { NodeReplacement, TestEnricher } from "@prismshadow/penguin-testing";
import { DbTestModule } from "../../db/test/testing.js";
import { HttpTestModule } from "../../http/test/testing.js";
import { ObservabilityTestModule } from "../../observability/test/testing.js";
import { ProjectTestModule } from "../../project/test/testing.js";
import { SessionTestModule } from "../../session/test/testing.js";
import { SettingTestModule } from "../../setting/test/testing.js";
import { SysTestModule } from "../../sys/test/testing.js";
import { WorkspaceTestModule } from "../../workspace/test/testing.js";
import { FeishuSdkProvider } from "../src/feishu-connector.js";
import type { FeishuSdk } from "../src/feishu-sdk.js";
import { MessagingStoreModule } from "../src/plugin.js";
import type { QQTransport } from "../src/qq-api.js";
import { QQTransportProvider } from "../src/qq-connector.js";
import { QQScanTransportProvider } from "../src/qq-scan.js";
import type { QQScanTransport } from "../src/qq-scan.js";
import { MessagingSchema } from "../src/schema.js";
import type { TelegramTransport } from "../src/telegram-api.js";
import { TelegramTransportProvider } from "../src/telegram-connector.js";
import type { WeChatTransport } from "../src/wechat-api.js";
import { WeChatTransportProvider } from "../src/wechat-connector.js";
import { WeChatScanTransportProvider } from "../src/wechat-scan.js";
import type { WeChatScanTransport } from "../src/wechat-scan.js";

export interface MessagingTestOptions {
  /** Test double: the Feishu connector's SDK (avoids real Lark network / long connections). */
  feishuSdk?: FeishuSdk;
  /** Test double: the Telegram connector's Bot API transport. */
  telegramTransport?: TelegramTransport;
  /** Test double: the QQ connector's OpenAPI + gateway transport. */
  qqTransport?: QQTransport;
  /** Test double: the QQ scan-to-connect transport. */
  qqScanTransport?: QQScanTransport;
  /** Test double: the WeChat connector's long-poll + CDN transport. */
  wechatTransport?: WeChatTransport;
  /** Test double: the WeChat scan-to-connect transport. */
  wechatScanTransport?: WeChatScanTransport;
}

@Module()
export class MessagingTestModule {
  @Bind("default") readonly default: TestEnricher<MessagingTestOptions> = {
    domain: "library/messaging",
    modules: [MessagingSchema, MessagingStoreModule],
    deps: [
      DbTestModule,
      HttpTestModule,
      ObservabilityTestModule,
      ProjectTestModule,
      SessionTestModule,
      SettingTestModule,
      SysTestModule,
      WorkspaceTestModule,
    ],
    edgeReplacements: (opts) => {
      const out: NodeReplacement[] = [];
      if (opts.feishuSdk) out.push([FeishuSdkProvider, { feishuSdk: { sdk: opts.feishuSdk } }]);
      if (opts.telegramTransport) {
        out.push([
          TelegramTransportProvider,
          { telegramTransport: { transport: opts.telegramTransport } },
        ]);
      }
      if (opts.qqTransport) {
        out.push([QQTransportProvider, { qqTransport: { transport: opts.qqTransport } }]);
      }
      if (opts.qqScanTransport) {
        out.push([
          QQScanTransportProvider,
          { qqScanTransport: { transport: opts.qqScanTransport } },
        ]);
      }
      if (opts.wechatTransport) {
        out.push([
          WeChatTransportProvider,
          { wechatTransport: { transport: opts.wechatTransport } },
        ]);
      }
      if (opts.wechatScanTransport) {
        out.push([
          WeChatScanTransportProvider,
          { wechatScanTransport: { transport: opts.wechatScanTransport } },
        ]);
      }
      return out;
    },
  };
}
