/**
 * The words of a phrase in a launch tile's name (src/components/shell/launch-grid/phrase-breaks):
 * the pieces a line may break between when the phrase is too long for one.
 *
 * - Given a run of Chinese characters, the pieces are its words: characters the dictionary splits
 *   one by one stay together, and a single character left alone binds to the word before it at the
 *   end of the run and to the word after it anywhere else, so no piece starts or ends one
 *   character into a word.
 * - Given text in Latin script, or the text around such a run, it stays inside its piece; the
 *   pieces always spell the phrase.
 *
 * The phrases are from the App Center titles of the apps repository's plugins.
 */
import { describe, expect, it } from "vitest";
import { phrasePieces } from "../src/components/shell/launch-grid/phrase-breaks";

describe("the pieces of a Chinese phrase", () => {
  it("are its words", () => {
    expect(phrasePieces("英雄联盟全球总决赛主题曲")).toEqual([
      "英雄",
      "联盟",
      "全球",
      "总决赛",
      "主题曲",
    ]);
    expect(phrasePieces("英语学习工作台")).toEqual(["英语", "学习", "工作台"]);
  });

  it("keep the characters the dictionary splits one by one together as one word", () => {
    expect(phrasePieces("拼豆创作工作台")).toEqual(["拼豆", "创作", "工作台"]);
    expect(phrasePieces("遥测与外传检测")).toEqual(["遥测", "与外传", "检测"]);
    // The owner's case: the word may not lose its first character to the line before.
    expect(phrasePieces("操控小白龙")).toEqual(["操控", "小白龙"]);
  });

  it("bind a lone character to the word before it at the run's end, else to the word after it", () => {
    expect(phrasePieces("猪猪的摸鱼小世界")).toEqual(["猪猪的", "摸鱼", "小世界"]);
    expect(phrasePieces("秦始皇骑北极熊")).toEqual(["秦始皇", "骑北极熊"]);
    expect(phrasePieces("自进化规则机器人")).toEqual(["自进化", "规则", "机器人"]);
  });

  it("leave Latin text and the text around a run whole, and spell the phrase", () => {
    expect(phrasePieces("Snowboarding")).toEqual(["Snowboarding"]);
    for (const phrase of ["3D卡丁车竞速", "AI角色对话", "录屏工坊", "读代码与文档"]) {
      const pieces = phrasePieces(phrase);
      expect(pieces.join("")).toBe(phrase);
      for (const piece of pieces) expect(piece).not.toBe("");
    }
  });
});
