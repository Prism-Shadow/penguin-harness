/**
 * Round d6 machines pin (W2): the banner's Update now with one machine behind confirms by that
 * machine's name ('Update build-runner?', button 'Update'); two or more keep 'Update all (n)'
 * with the plural body.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

describe("update confirm", () => {
  const page = source("../machines-page.tsx");
  const en = source("../../../../../packages/web/src/lib/strings-en.ts");
  const zh = source("../../../../../packages/web/src/lib/strings.ts");
  it("names the one machine", () => {
    expect(page).toContain("if (pendingVerb.ids.length === 1)");
    expect(page).toContain('title: c.updateTitle(aliasOf(pendingVerb.ids[0] ?? ""))');
    expect(page).toContain("label: S.machines.detail.toolbar.update,");
    expect(page).toContain("body: c.updateBody,");
    expect(zh).toContain("updateTitle: (alias: string) => `更新 ${alias}？`");
    expect(zh).toContain(
      'updateBody: "将重装程序、重启服务并重新连接，期间正在用它的人会短暂断开。"',
    );
    expect(en).toContain("updateTitle: (alias: string) => `Update ${alias}?`");
    expect(en).toContain(
      '"It reinstalls the program, restarts its server and reconnects; anyone using it is briefly cut off."',
    );
  });
  it("keeps the batch confirm for two or more", () => {
    expect(page).toContain("title: S.machines.updateAll(pendingVerb.ids.length)");
    expect(en).toContain("`Update all (${count})`");
    expect(en).toContain("`Update these ${count} machines to this server's version?");
    expect(en).not.toContain('"this machine" : `these');
    expect(zh).toContain("`全部更新（${count}）`");
  });
});
