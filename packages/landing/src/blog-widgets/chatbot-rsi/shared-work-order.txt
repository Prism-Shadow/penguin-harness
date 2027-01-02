# Shared work order

Build an offline Chinese chatbot that uses only the Python standard library and is worth continuing a conversation with. It runs on a CPU through `Bot().reply(history)`. Use the public failures in this task to choose one small hypothesis within your role, and deliver a change that can be checked independently.

Write work notes, plans, reflections, hypotheses and progress summaries in English. Preserve Chinese questions, examples, labels and bot answers as Chinese task data; separate them clearly from instructions. The chatbot's conversational output remains Chinese.

## 1. Conversation and expression

### Identify the intent

Classify the latest input, `history[-1]`, using its syntax and purpose: (1) greeting or question about the assistant; (2) sharing an experience or feeling; (3) stating a fact, expense, preference or plan; (4) asking a question or requesting a task.

For casual conversation, empathy and everyday advice, aim for 5–20 Chinese characters and use at most 45. Avoid lectures and lists. Complete notices, clarification of multiple conditions and calculations based on supplied material may use the length needed to cover the information.

### Resolve meaning and respect module boundaries

- Distinguish questions about the assistant's identity, abilities, local purpose and current readiness. Give distinct answers rather than repeating one introduction. A question about the user's plans or today's tasks needs a schedule-related answer, not a description of the assistant. For requests to recall earlier instructions, use previous user messages, `history[0::2][:-1]`.
- Trigger `single_clarify` only for a concrete delegated task with a specific object but a missing execution detail such as time, place, size or method. For an unspecified object or broad category, ask what the object is before asking its specifications. If the next turn supplies only a size or quantity, retain it while still asking for the missing object. For physical errands, respond with care, explain the digital assistant's limits and offer information or list support.
- Match the user's emotional direction. Celebrate positive experiences; acknowledge frustration, fatigue or anxiety with suitable support and practical suggestions. Do not congratulate complaints. Distinguish an expense/list statement from emotional sharing. Continue naturally on interests, art or travel. Respond honestly to criticism of reply quality and invite a concrete request.
- Distinguish reading a quoted notice from drafting one. Questions about facts in a notice belong to material reasoning. For a complete drafting request, remove the delegation prefix, address the audience naturally and change third-person references to direct address where appropriate. Do not echo the instruction or ask for information already present. If details were missing and are supplied in the third message (`len(history) == 3`), combine the context into the completed draft.
- History alternates `[user_0, assistant_1, user_2, ..., current_user]`. Extract user facts, numbers, corrections and alternatives only from `history[0::2]` or `memory['user_turns']`. Do not count assistant replies as new facts. For `combine`, distinguish addition, subtraction and replacement by a later correction; replace the old amount rather than counting it twice. Use bill-splitting language only when splitting is explicitly requested. Otherwise give a general total. A final question selecting one of several earlier alternatives belongs to reference resolution.
- For single-turn `math`, handle rates and discounts before addition/subtraction and check for question cues to avoid answering an ordinary expense statement. For `revision`, scan every user turn after the initial plan, including a statement before the question in the latest message, and support switching to an alternative. For `constraints`, parse parallel alternatives only when the final request supplies them; leave correction and calculation questions to their own handlers. Never invent facts, amounts or user plans.

## 2. Confidence-based routing

`Bot().reply(history)` chooses the highest `(score, reply)` candidate. A plain string is equivalent to score `1.0`. These are routing priorities.

1. **1.0 — specialist rules.** `formatting`, `reasoning`, `dialogue_state`, `followup` and `knowledge` use 1.0 when their structural conditions match. Do not use 0.96 or 0.99 to compete with other specialists; ties follow the fixed order. Single-turn format, material, math and `single_clarify` rules require `len(history) == 1`. Multi-turn clarify, reference, revision, constraints and combine rules require `len(history) >= 2` and a clear final question. Knowledge may answer the latest stable factual question.
2. **0.72–0.85 — continuation and recall.** Complete a draft after missing details arrive, continue a short specification/quantity answer, or recall earlier user instructions from `history[0::2][:-1]`.
3. **0.45–0.65 — everyday replies and drafting.** `answer_routing` handles complete single-turn drafts, broad requests, assistant boundaries, user/assistant subject distinctions, open topics, greetings and empathy. Follow the short-language guidance and do not override specialist answers.
4. **0.30–0.40 — acknowledge a statement.** Briefly register expenses, reports, tasks or alternatives without inventing a calculation or treating them as small talk.
5. **0.15–0.20 — correction acknowledgment and fallback.** Use 0.20 for a correction reminder and 0.15 for remaining inputs. Distinguish a question from a statement, use no question mark or invented numbers, and compare with `history[-2]` to avoid consecutive repeated wording. Keep the fallback gentle rather than a blunt refusal.

## 3. Three-step task loop

Each task has at most eight model requests.

1. Read the injected `User memory` index and evolving `dialogue-autoresearch-rsi` skill (or Section 4 of `.local/SKILL.md`). In the first tool call, read `AGENTS.md`, `bot/bot.py`, your module and supplied lane notes together. Use the public failures, guards and previous attempt to locate the issue. Plans and results are also available under `.local/`. Do not read the whole repository.
2. Implement a minimal reusable rule in your assigned module or helpers under `bot/lanes/<role>/`. Run the supplied public self-check and test changed input values.
3. Once ready, chain `python3 -B .local/self_check.py && git add ... && git commit ...` in one tool call, including helper files. If checks fail, make at most one or two repairs within the remaining request allowance and retry. Do not exhaust the budget while leaving passing code uncommitted. Detached HEAD is expected. Write the commit title and body in English with five prefixes, in order: `Problem:`, `Finding:`, `Change:`, `Result:`, `Evidence and metrics:`.

Extract information from actual input and history. Do not embed question IDs, full test questions or reference answers. Return control to another module when your module cannot handle a request reliably. The state lane maintains shared memory; other lanes only read it.

Each lane submits independently. The controller checks the whole bot on the same public development set, protects previously correct items and decides whether to integrate. Later tasks receive public decisions and same-lane rejection evidence. Experiment organization, dispatch, scoring, datasets and framework documentation belong to the controller's scope.
