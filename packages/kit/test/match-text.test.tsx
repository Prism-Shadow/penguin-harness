import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { MatchText, matchRanges } from "../src/components/match-text"

const marked = (html: string) => [...html.matchAll(/<mark[^>]*>([^<]*)<\/mark>/g)].map((m) => m[1])

describe("MatchText", () => {
  it("marks every place of what was searched for, whatever its case", () => {
    const html = renderToStaticMarkup(<MatchText match="re">Release, then rest</MatchText>)
    expect(marked(html)).toEqual(["Re", "re"])
    expect(html.replace(/<[^>]+>/g, "")).toBe("Release, then rest")
  })

  it("joins words that meet or overlap into one mark", () => {
    expect(matchRanges("codediff", ["code", "diff"])).toEqual([[0, 8]])
    expect(matchRanges("aaa", ["aa"])).toEqual([[0, 3]])
  })

  it("adds nothing for an empty search, no match, or a letter whose lower case is longer", () => {
    for (const [text, match] of [["Release", ""], ["Release", "zz"], ["İstanbul", "stan"]] as const)
      expect(renderToStaticMarkup(<MatchText match={match}>{text}</MatchText>)).toBe(text)
  })

  it("takes the places of a search that knows them", () => {
    expect(marked(renderToStaticMarkup(<MatchText ranges={[[0, 1], [5, 9]]}>Code Diff</MatchText>))).toEqual(["C", "Diff"])
  })
})
