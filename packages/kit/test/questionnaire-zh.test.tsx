import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { KitProvider } from "../src/components/kit-provider"
import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoices,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireTitle,
} from "../src/components/questionnaire"

// A reader moves between questions, not pages: the buttons have their own strings and don't
// borrow Pagination's 上一页 / 下一页 (V3R9-cc-004).
function form() {
  return (
    <Questionnaire>
      <QuestionnaireItem name="scope">
        <QuestionnaireTitle>Which tests?</QuestionnaireTitle>
        <QuestionnaireChoices>
          <QuestionnaireChoice value="targeted">Targeted</QuestionnaireChoice>
        </QuestionnaireChoices>
      </QuestionnaireItem>
      <QuestionnaireItem name="delivery">
        <QuestionnaireTitle>How to deliver?</QuestionnaireTitle>
        <QuestionnaireChoices>
          <QuestionnaireChoice value="patch">Patch</QuestionnaireChoice>
        </QuestionnaireChoices>
      </QuestionnaireItem>
      <QuestionnaireActions>
        <QuestionnairePrevious />
        <QuestionnaireNext />
      </QuestionnaireActions>
    </Questionnaire>
  )
}

describe("Questionnaire buttons", () => {
  it("say 上一题 and 下一题 in zh, not Pagination's 上一页 and 下一页", () => {
    const html = renderToStaticMarkup(<KitProvider locale="zh">{form()}</KitProvider>)
    expect(html).toContain("上一题")
    expect(html).toContain("下一题")
    expect(html).not.toContain("上一页")
    expect(html).not.toContain("下一页")
  })

  it("say Previous and Next in en", () => {
    const html = renderToStaticMarkup(form())
    expect(html).toMatch(/>Previous</)
    expect(html).toMatch(/>Next</)
  })
})
