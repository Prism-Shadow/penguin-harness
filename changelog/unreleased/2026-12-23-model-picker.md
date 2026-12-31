# The model picker: providers on the left, their models on the right

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** `library/model`, `web`

[中文版](2026-12-23-model-picker.zh.md)

**Layout.** The picker is one design everywhere: a search box on top, the providers with their counts on the left, the models on the right. It opens on its button; in a narrow window it comes from the bottom, with the providers in a row over the list. With one provider there is no left side. The size is settled as it opens and stays the same while you search or change the provider.

**What a model shows.** Its maker's mark, its name, and at fixed places a picture icon where it reads images and a key icon where its provider has no key. The provider's name stands beside a model only where providers are mixed. A cut name is shown in full for the row the pointer or the arrow keys rest on.

**Recent.** The models last used in the project come first, once nine or more can be chosen. This browser remembers them.

**Search** goes through every provider, whichever one is chosen, and says how many models match. The provider counts become matches, and one press narrows them.

**Models without a key** stand in one entry at the end of the providers, each provider with a button that leads to its key. The switch that showed them is gone. New is a button to the Models page: under the providers, or beside the search box where there is no left side.

**Keyboard.** The search box has the keyboard. Up and Down go through the models, Left at the start of the box goes to the providers, Right or Enter comes back, Enter chooses, Escape empties the search and then closes. Option and a digit (Alt off macOS) still go to a provider.

**Marks.** Models carry the mark of their maker, whichever provider serves them. New are the marks of Z.ai, ModelScope, Claude, Kimi, Tencent Hy, Xiaomi, ByteDance, Meituan, NVIDIA, Meta, Xiaohongshu, Mistral and OpenAI (from Simple Icons 15.22.0). A mark whose colour is too faint is shifted until it reads, in light and in dark.

**Screen readers.** While no model is chosen, the button is called "Choose model", once and without a thinking level.
