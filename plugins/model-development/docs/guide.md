# Model Development

## When to use

The user wants to fine-tune a model, or to run one on their own hardware and use it here.

## How

| The task | Read the Skill |
| --- | --- |
| Fine-tune, merge, export | `llamafactory` |
| Serve on GPUs, for several users or Agents | `vllm` |
| Run a model on one computer | `ollama` |

Each ends by registering the endpoint as a model of the Project, which is described in [Models & Providers](../../../guides/models.md).

## Limits

- Training and serving need the hardware the Skill names. Check the machine's GPU and disk before you download a model.
- A model an Agent runs on must support tool calling; `vllm` says which option turns it on.

## Extend

Support for another framework is another Skill in `skills/`, with the same ending: a tested endpoint, registered as a model.
