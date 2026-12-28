# Settle the brief once

Only ask for choices the user has left open. Keep the reply in their language. After their answer, continue with [Web Design](../SKILL.md).

## The question round

At most three questions, each asked only when nothing has settled it: the request, an earlier answer in this conversation, the Workspace, or the user memory index in your context. A question the user has already answered is never asked again. When no question is open, build without asking.

Honour an explicit destination first. If the Workspace already has a project, work there. Look for a repository in the current directory or its parents within the Workspace, or a project manifest such as `package.json` or `pyproject.toml` in the current directory. Find the existing page, templates or web backend before scaffolding anything. For a new project, respect a saved `workbench-or-app` preference in the user memory index. Only ask about Workbench versus standalone when neither the context nor the user settles it.

Keep the direction for a targeted repair or when a brand, mockup, established design system or requested look already guides the work. For a new standalone identity or an open-ended visual redesign, use [the product studies](references.md) to offer two or three genuinely different directions. Give each a short name and one line about the type, colour, feel and specific reference. Put the recommendation first and “你来定” / “You choose” last. For a redesign, add “保持现有外观” / “Keep the current look” immediately before that last option.

One gap in substance can justify a question, for example whose decision the page supports or which data the user has. Name a reasonable fallback in the placeholder. Assume minor details yourself.

Introduce a single A2UI block in one sentence and end the reply there. Run the `a2ui` Skill’s check on the draft. Use `choice` for one decision, or a `form` with one `text` field for a missing fact. Combine multiple questions in one `form`. The example below shows all three open in Chinese. Drop settled fields and remove the direction’s `hint` when the destination is known.

动手之前请先确认下面几项；选好之后我会一次做完，不再追问。

```a2ui
{ "type": "form", "id": "web-design-brief", "title": "开始之前", "submitLabel": "开始做", "fields": [
  { "id": "form", "label": "做成 Workbench，还是独立的外部应用？", "kind": "single", "default": "是，做成 Workbench", "options": [
    { "label": "是，做成 Workbench", "value": "做成 Workbench（内嵌页面）", "description": "嵌在对话旁的标签页，可全屏打开；由本 Agent 托管，不用另起服务。", "recommended": true },
    { "label": "否，做独立应用", "value": "做成独立的外部应用", "description": "在工作区新建一个项目，自带启动命令，可以单独部署。" },
    { "label": "每次都是", "value": "做成 Workbench，以后都这样，不用再问", "description": "把这个偏好记进用户记忆，下次不再问。" },
    { "label": "每次都否", "value": "做成独立应用，以后都这样，不用再问", "description": "把这个偏好记进用户记忆，下次不再问。" }
  ] },
  { "id": "direction", "label": "选一个视觉方向", "kind": "single", "hint": "只对独立应用生效；Workbench 跟随 PenguinHarness 的主题。", "default": "<推荐的方向>", "options": [
    { "label": "<推荐的方向>", "description": "<一行：字体、色彩与气质，学自哪个参考>", "recommended": true },
    { "label": "<方向二>", "description": "<一行>" },
    { "label": "<方向三>", "description": "<一行>" },
    { "label": "你来定", "value": "你来定，按推荐的方向做", "description": "我按推荐的方向做。" }
  ] },
  { "id": "missing", "label": "<缺的那一项，如：这个页面主要给谁用？>", "kind": "text", "placeholder": "留空则按「<你的假设>」来做" }
] }
```

For a redesign, the direction field adds `{ "label": "保持现有外观", "value": "保持现有外观，只修细节", "description": "风格不变，只改层级、间距、状态和细节。" }` before 你来定. When the form is the only open question, it is a `choice` block, introduced by 「这个页面可以做成嵌在 PenguinHarness 里的 Workbench（工作台页面），也可以做成独立运行的外部应用。你想要哪种？」: `{ "type": "choice", "id": "workbench-or-app", "question": "做成 Workbench，还是独立的外部应用？", "options": [...] }` with the same four options. The direction alone is a `choice` whose question is 「选一个视觉方向」.

In English: the sentence is "Before I build, please settle the choices below; once you answer, I'll build it in one go without more questions.", the title "Before I build" and the button "Start building". The form question is "Build it as a Workbench, or as a standalone app?", with the labels "Yes, a Workbench", "No, a standalone app", "Always a Workbench" and "Always a standalone app", the values "Build it as a Workbench (an embedded page)", "Build it as a standalone app", "Build it as a Workbench, and always do so without asking" and "Build it as a standalone app, and always do so without asking", and the descriptions "A tab beside the chat that also opens full page; this Agent hosts it, with no server to run.", "A new project in the Workspace with its own start command, deployable on its own." and, on both "always" cards, "Saves this preference to user memory, so you are not asked again." Alone, it is introduced by "This page can be a Workbench inside PenguinHarness or a standalone app that runs on its own. Which would you like?" The direction question is "Pick a visual direction", its hint "Applies to a standalone app; a Workbench follows PenguinHarness's theme."; "You choose" fills "You choose: go with the recommended direction" ("I'll go with the recommended direction."), and "Keep the current look" fills "Keep the current look and fix the craft" ("Same style; only the hierarchy, spacing, states and details change."). The gap's placeholder reads "Leave blank and I'll assume <assumption>."

On the answer:

- **Workbench**: build it with the `penguin-plugin` Skill. Follow its defaults for installation and App Center visibility and use [the frame guidance](layout.md#inside-penguin). If a Skill will do the user’s task, follow the [assistant workflow](chat-interface.md#workbench-assistants).
- **Standalone app**: scaffold a project in the Workspace as this Skill describes.
- **An "always" answer**: first save it to user memory, then build. Write `<user memory dir>/workbench-or-app.md`:

  ```markdown
  ---
  name: workbench-or-app
  description: Default for new web pages and 工作台 — Workbench (embedded) or standalone app
  updated_at: <YYYY-MM-DD>
  ---
  **Default:** Workbench | standalone app.
  **Why:** the user answered "每次都是" / "每次都否" on <date>.
  **How to apply:** when a web page or 工作台 is requested and the Workspace holds no web project it belongs to, build the default without asking. The user can change it by asking.
  ```

  and add a line to `memory/user/MEMORY.md`: `- [Web pages: Workbench or app](workbench-or-app.md) — default <Workbench|standalone app>, set <date>; applies when the Workspace holds no web project`. If memory is not writable in this conversation (a sandboxed Session), say so in one sentence and build what the user chose this time.
- **A direction**: use it for the [design direction](../SKILL.md#choose-a-direction-the-product-can-sustain). "你来定" means the one you recommended, and "保持现有外观" means the current look, written down from the existing styles.
- **The gap**: use the answer; left blank, it is the assumption the placeholder named.
- **Anything still open** (a field skipped, a reply that answers only part): decide it yourself and list it with the assumptions in the final reply. There is never a second round.
