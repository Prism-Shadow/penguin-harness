---
title: Models & Providers
description: Add models to a Project, set API keys and the default model, and choose thinking levels and fast mode.
---

Each Project has its own model table: the models its conversations can use, grouped by provider, with their credentials, limits, and prices. You manage the table on the **Models** page. An agent is never tied to a model; the model is chosen when a conversation starts.

- To find your way around, see [The Models page](#the-models-page).
- To add models, see [Add a model group](#add-a-model-group), [Add a model](#add-a-model), or [Create a model group with AI](#create-a-model-group-with-ai).
- To give models credentials, see [Set API keys](#set-api-keys) and [Group settings](#group-settings).
- To choose which model new conversations use, see [Set the default model](#set-the-default-model).
- To tune requests, see [Thinking levels](#thinking-levels) and [Fast mode](#fast-mode).
- For the full list of built-in providers and the file format, see [Built-in provider groups](#built-in-provider-groups) and [The per-Project model table](#the-per-project-model-table).

## The Models page

In the **App Center**, select **Models**. The list on the left holds **Used by default** and the providers; what you select in it opens on the right. On a narrow screen the list comes first, and **All providers** leads back to it. The browser remembers the provider you opened last, per Project.

These docs call a provider's models and the connection they share a **group**, and the key they share the **group key**.

- **Used by default.** The models for new chats, for the multimodal jobs and for the tools; see [Set the default model](#set-the-default-model).
- **Ready to use** and **Not connected yet.** Every provider is in one of these two parts. In each, your favorites come first. The built-in groups follow the order in [Built-in provider groups](#built-in-provider-groups); the groups you create come after them, sorted by name. A built-in group with no models is hidden, except **Custom** and, for the Project owner, favorites.
- **Favorites.** TokenDance, Penguin Go, DeepSeek, OpenRouter, Google Gemini, OpenAI and Anthropic are favorites to begin with. Under **Not connected yet** only favorites are in view: the last row, such as "15 more", unfolds the other providers, and the browser remembers whether you unfolded them. To change a favorite, open the provider and select the star at its top right (**Add to favorites** or **Remove from favorites**), or drag its row next to a favorite or away from them. Favorites are saved in this browser and apply to every Project.
- **Order of the providers.** Drag a row to move it within its part. The order is saved in this browser, per Project, and the model picker in the chat uses the same order.
- **Search.** Type in **Search models** to find models by id, name or provider. **All results** then takes the place of **Used by default** and shows every match, and the list keeps only the providers with one.
- **Order within a group.** A group is divided by what its models are for: chat, image generation, text to speech, video generation and so on. In each part the newest come first: a line of models runs from the highest version in its names down, and the lines follow the built-in catalog. To change it, select “…” at the top right of the provider and choose **Newest first**, **Price (low to high)**, **Price (high to low)** or **Name (A→Z)**. The price orders compare the price billed right now, after a running promotion or off-peak rate, weighted as 85% cache hits, 10% cache misses (cache writes) and 5% output. Models without a price always come last, and equal prices are ordered by name. In the menu, the current choice is checked. Each group keeps its own order, saved in this browser. Search results follow it; the order of the groups and the model picker in the chat do not change.

Each row shows a model's display name and tags, what it reads besides text, its context window and its price. What a model reads stands as a small coloured tile per kind: images, video, audio or files. A key is mentioned only where it isn't the group's: **Own key** or **No key**.

| Tag | Meaning |
| --- | --- |
| **Default** | The Project's default model |
| **Preview** | The provider calls the model a preview |
| **Vision model** | The model reads images for models without vision |
| **Fast** | Fast mode is on |
| **In use** | The model is chosen for a multimodal job or a tool |

A price is one figure for input and one for output, per million Tokens, or **Free** when all three prices are 0. While a promotion or an off-peak rate applies, **N% off** stands before it; see [Prices and promotions](#prices-and-promotions). A model billed another way has one price with its unit, such as an hour of audio, a million characters or an image. Hover over a price to see every figure, cache hits included, and the off-peak hours where there are any. The currency is the one chosen in the [Cost Center](/usage): **USD $** or **CNY ¥**, converted at a fixed rate of 7. An image, video or speech model shows its output at the price of what it makes; what it charges for text is in the note over the price.

Select a model to open its settings. The dialog opens on what the model reads and makes, its price, its context window with the Tokens it has used so far, and its longest output; below, make it the default or the vision model. Its key, address and other settings are in the fold under that, **Key, address and advanced settings**. **Model page** leads to the model's own page.

A provider opens with its logo, its name and its model count, **Recommended** on TokenDance, and at the top right the star that makes it a favorite and a **…** menu. The menu holds, where they apply:

- **Add model**, on **Custom**, **vLLM**, **OpenRouter**, **TokenDance**, **SiliconFlow**, **Atlas Cloud**, **Runcrate** and groups you created; see [Add a model](#add-a-model);
- **Check balance**, on TokenDance, Penguin Go and DeepSeek once the group has a key; see [Account balances](#account-balances);
- **Speed test**, once the provider can be used; see [Measure speed](#measure-speed);
- the order of the group's models;
- **Provider settings…**; see [Group settings](#group-settings);
- **Delete provider**, on groups you created; see [Delete a group](#delete-a-group).

Below that, one row is about the connection:

- Under **Not connected yet** it is the way to connect: paste a key and select **Connect**. **Get a key** opens the provider's key console. TokenDance, Penguin Go and ModelScope offer **Sign in** first; see [Connect an account](#connect-an-account). On **Custom**, **vLLM** and groups you created, **Set address** opens the group's settings instead.
- Under **Ready to use** it shows the masked key, the balance where there is one, and **Change key**, which opens the group's settings. On a group you can sign in to, a **Connected** menu takes the place of **Change key**.

Only the Project owner can change models and credentials. Members can search, reorder the providers, mark favorites and sort a group's models in their own browser, see, pin and refresh balances, see how a provider is connected, and open a model's settings read-only.

## Add a model group

A group you create works like the **Custom** group: its models use one of the generic protocols and need a base URL, their own or the group's (see [Group settings](#group-settings)).

On the **Models** page, select **Add provider**, then choose how:

- **Enter address and key** takes the models from the endpoint's own list; see [Import models from an endpoint](#import-models-from-an-endpoint).
- **Add models one by one** starts with a name; see [Create an empty group](#create-an-empty-group).
- **Let AI add it** gives the work to an agent; see [Create a model group with AI](#create-a-model-group-with-ai).

The first two ask for a **Provider name**. The group's id is made from it, and the line under the field shows it, as in "Shown as my-gateway". An id:

- starts with a lowercase letter or digit;
- uses only lowercase letters, digits, `-` and `_`;
- is at most 32 characters long;
- cannot match a built-in group or an existing group.

### Create an empty group

1. Select **Add provider**, then **Add models one by one**.
2. Enter the **Provider name** and select **Next**. The **Add model** dialog opens for the new group.
3. Add the first model; see [Add a model](#add-a-model).

The group appears in the list once its first model is saved.

### Import models from an endpoint

**Enter address and key** fills a new group with the models you pick from the list an OpenAI-compatible or Anthropic-compatible endpoint serves.

1. Select **Add provider**, then **Enter address and key**, and enter the **Provider name**.
2. In **API key**, enter the endpoint's key. The server's `OPENAI_*` / `ANTHROPIC_*` variables are not used for an endpoint that is not the vendor's own (see [Set API keys](#set-api-keys)), so a listing without a key is refused.
3. In **Custom base URL**, enter the endpoint's base URL.
4. Select **Detect** beside the field, or pick the protocol from the menu at the right edge of the field. See [Detect a custom model's protocol](#detect-a-custom-models-protocol).
5. Select **Fetch model list**. PenguinHarness asks the endpoint for its model list and shows it under the fields, one model id per row, in the endpoint's order, every model ticked.
6. Untick the models you do not want. **Select all** and **Select none** act on the rows the filter matches; a list of more than 10 models also has a filter box, and filtering never changes a tick on a row it hides.
7. Select **Import {n} models**. Only the ticked models are saved into the new group. The button is unavailable while no model is ticked.

The list belongs to the API key, base URL and protocol it was fetched with: it is hidden while any of them differs from what it was fetched with, and comes back with its ticks when all three match again. While the list is being fetched or the models saved, those three fields cannot be edited.

The base URL, the protocol and the key you entered are saved once, as the group's settings; the imported models carry none of them and follow the group. Only the model id comes from the endpoint: prices, context window, and display name stay empty, and vision stays off until you detect it or turn it on. That is the same starting point as a model you add by hand.

Some ids are never offered in the list, and the result says how many: "Imported {added} models, skipped {skipped} entries". An id is skipped when it is empty, longer than 200 characters, contains control characters, or repeats an id already listed. Models you untick are not counted as skipped.

A failed detection only turns the protocol suffix amber; you can still pick the protocol by hand or add the models one by one instead.

The listing uses `POST /api/projects/:id/models/list` (owner only), which calls MMSP's `listModels()` on that protocol's client with a 20-second limit.

### Type model IDs when the endpoint cannot list them

Many OpenAI-compatible gateways and private deployments do not serve `/models`, or need a different key for it, yet serve completions fine. When fetching the model list comes to nothing — the protocol cannot list models, the request fails, or the list holds no usable id — a **Model IDs** box appears, and the dialog says why and asks you to type them there (for example "Fetching the model list failed (404 Not Found) — type the model IDs above"). Nothing is saved yet.

1. In **Model IDs**, type one model id per line (commas or spaces also separate them). Each uses this group's base URL, API key and protocol.
2. Optionally, select **Test** at the box's top-right. It sends one request for the first id with the base URL, key and protocol as typed, says the result in a toast, and saves nothing.
3. Select **Add {n} models**. They are saved the way an import saves: the connection once, as the group's settings, and the models carry none of it and follow the group. A repeated or unusable id is not added and is counted as skipped ("Added {added} models, skipped {skipped} entries").

**Fetch model list** stays beside that button, so you can fetch again after changing the key or the URL; a list that lands is shown instead of the box, and what you typed stays until the dialog closes. Models added this way can be edited, tested and deleted like imported ones.

### Delete a group

1. Open a group you created, and in its **…** menu select **Delete provider**.
2. Confirm the deletion.

All of the group's models, their API keys and the group's settings are removed. Built-in groups cannot be deleted.

## Add a model

**Add model** is in the **…** menu of **Custom**, **vLLM**, **OpenRouter**, **TokenDance**, **SiliconFlow**, **Atlas Cloud**, **Runcrate** and the groups you created. The other built-in groups — the vendors and the other gateways — carry their built-in models only; see [Built-in models only](#built-in-models-only).

1. Open the provider, and in its **…** menu select **Add model**.
2. In **Model ID**, enter the model id exactly as the provider's API expects it, for example `qwen3-32b`. **Get model IDs** opens the provider's model list.
3. Optional: in **Display name**, enter a display name. An empty display name shows the model id.
4. Check **Provider**: it starts on the one you came from.
5. Optional: open **Details**, collapsed by default, for everything else. A new model follows its group's connection, so the connection fields there are overrides:
   - **API key** and **Custom base URL**: a field the group sets reads "Leave blank to use the provider's setting"; leave it empty to follow the group, or type a value of the model's own. The model needs a key, its own or the group key, whenever a base URL other than its client's default endpoint is set on it or its group: the environment's key goes only to that endpoint. On **OpenRouter**, **TokenDance**, **SiliconFlow**, **Atlas Cloud** and **Runcrate**, an empty base URL uses the gateway's endpoint on the group; on the other groups the base URL is required unless the group's settings give one.
   - The protocol, picked from the suffix of the base URL field or found with **Detect**; see [Detect a custom model's protocol](#detect-a-custom-models-protocol).
   - **Context window**: the model's context window in Tokens. For a model that is not in the built-in catalog, an empty field saves as 1000000.
   - **Max output tokens**: the most output Tokens per request. Leave it empty to use the agent's setting; lower it for models with a small context.
   - **Cache read price**, **Cache write price**, and **Output price**: per million Tokens, in the display currency; they are stored in USD. Fill in all three or none; with none, the model's usage is not costed.
   - **Vision support**, if the model accepts images, or **Detect**; see [Detect vision support](#detect-vision-support). New models in **Custom** and in groups you created start with vision off; models you add to **vLLM** start with it on.
   - **Audio input** lets the model receive WAV and MP3 clips in chat. Turn it on if the model accepts audio, or select **Detect** beside it.
   - **Fast mode**; see [Fast mode](#fast-mode).
   - **Test**; see [Test a connection](#test-a-connection).
6. Select **Add**. If a required field inside **Details** is missing or invalid, for example a **Custom** model with no base URL of its own or its group's, **Add** opens **Details** and moves to that field.

Which protocol a new model uses depends on its group:

- **vLLM** uses `openai-chat-vllm-adapter`, **OpenRouter** `openai-responses`, and **TokenDance**, **SiliconFlow**, **Atlas Cloud** and **Runcrate** `openai-chat`, the protocol a new Project stores in the group's settings. The model stores none and follows its group.
- **Custom** and groups you created: the group's protocol when its settings set one; otherwise pick the protocol from the base URL field, or detect it. See [Detect a custom model's protocol](#detect-a-custom-models-protocol).

### Built-in models only

Every built-in group except **Custom**, **vLLM**, **OpenRouter**, **TokenDance**, **SiliconFlow**, **Atlas Cloud** and **Runcrate** carries the models in PenguinHarness's built-in catalog and nothing else. Their keys are managed per group, and which models they hold is the catalog's to decide.

- These groups have no **Add model**, and a model's settings do not offer them as a provider to move it to.
- The server refuses a new model in one of these groups unless it is one of the group's built-in models: saving it fails with "This group carries its built-in models only". `penguin config model add` refuses it the same way. A built-in model you deleted can be added back, which is what **Add new models** does.
- Models already in these groups stay where they are, including ones you added to a gateway group before this rule. They keep working, and you can edit them, rename them within the group, or delete them.
- A vendor group (DeepSeek, Google Gemini, OpenAI, Anthropic, Z.AI, Moonshot, MiniMax) supports only the vendor's own API. If one of its models has an id that cannot be routed that way, the model is marked and offers **Move to a custom provider**. Use **Custom** for OpenAI-compatible endpoints.
- The gateway groups keep the protocol a new Project stores for them: OpenRouter uses `openai-responses`, and the other OpenAI-compatible gateways use OpenAI Chat Completions. Penguin Go models share the group's `mmsp` protocol; OpenCode Go's built-in models each store their own protocol.

### Edit or delete a model

Select the model's row to open its settings. What it reads and makes, its price, its context window and its longest output are at the top. Under **Use as**, **Set as default** makes a chat model the default, **Use** makes a model that reads images the vision model, and **Use model** chooses any other model for its jobs.

To change the model, open **Key, address and advanced settings**, which is closed each time the dialog opens. It holds the key, the model ID, the provider, the base URL and protocol, the context window, **Max output tokens**, the prices, **Fast mode** and **Thinking levels**. Change the fields and select **Save**. **Test** beside the key tries the connection, and **Delete model** is at the bottom. The switches and detection buttons for vision and audio appear only when you add a model.

An API key or base URL the model leaves to its group reads "Leave blank to use the provider's setting", without the group's value. An API key with nothing to fall back on, meaning no key of its own, no group key that reaches it and no environment variable the server sets, reads "Enter an API key", or "Leave blank to use no API key" for a model its client calls without a key (vLLM, a self-hosted MMSP server).

Changing **Model ID** or **Provider** renames the entry; its credential and its role as default or vision model move with it. **Delete model** removes the model's configuration and API key.

## Create a model group with AI

**Let AI add it** covers what an import cannot read: a model listing page that is not an OpenAI-compatible `/models` endpoint, a service described in words, or a built-in model to put back into its group.

> [!TIP]
> For an OpenAI-compatible endpoint that lists its own models, **Enter address and key** in the same menu is faster.

1. On the **Models** page, select **Add provider**, then **Let AI add it**. The **Let AI add a provider** dialog opens.
2. Paste the address of a model listing page or describe the service, or pick an example under **Try an example**.
3. Select **Open in a new chat**. A new conversation with the Project's default agent opens with the prompt filled in.
4. Send the prompt.

The fixed instructions tell the agent to use the `penguin-config` Skill and to:

- run `penguin config model add --provider <group> --model-id <upstream id> --project-id <project> --root <data root>` once per model, adding `--client-type openai --base-url <endpoint>` for an OpenAI-compatible endpoint. The data root is named because a command's environment does not carry it;
- when the source is a web page, fetch it first and add the models you named, or the most popular ones, about ten at most;
- ask once for a missing API key, or leave it empty for you to fill in on the **Models** page;
- never read or edit `.project_config.toml`;
- finish with `penguin config model list`.

The **Models** page reloads the table on every visit, so the new group is there when you come back from the conversation.

## Detect a custom model's protocol

Models in **Custom** and in groups you created speak one of MMSP's generic protocols, and the dialog can find out which one a base URL serves. A new custom model starts with no protocol selected: the suffix at the right edge of the base URL field reads **Select protocol**.

To detect the protocol, select **Detect** beside the base URL field. The server tries these requests in order and applies the first protocol it detects.

1. `openai-responses`: `POST {base}/responses` (OpenAI Responses API)
2. `ant-messages`: `POST {base}/v1/messages` (Anthropic Messages API)
3. `openai-chat`: `POST {base}/chat/completions`
4. `google-genai`: `GET {base}/v1beta/models?pageSize=1`

Google GenAI detection requires a successful model list response. Enter an API key if the endpoint requires one. For a Google service account, select Google GenAI manually.

A message names the protocol found, for example "Detected {name}; applied". The result lives only in the suffix, which shows the protocol path.

Detection tolerates common base URL mistakes:

- one `/v1` too many (`https://host/v1/v1`);
- one too few (`https://host` for an API served under `https://host/v1`);
- a whole endpoint URL pasted from a provider's documentation (`/chat/completions`, `/responses`, `/messages`, `/v1beta/models`).

It probes the cleaned-up base first, then its neighbouring form: the trailing `/v1` is removed if the URL has one, added if it does not. Each form is tried against the four protocols in order. The base URL field is then rewritten to the form that answered: "Detected {protocol}; base URL normalized to {url}".

To set the protocol by hand, select the suffix. The menu lists **OpenAI Responses** (`/responses`), **Anthropic Messages** (`/v1/messages`), **OpenAI Chat Completions** (`/chat/completions`), **Google GenAI (generateContent)** (`/v1beta/models`) and **MMSP** (`/stream`, an MMSP server), each with the path the client appends to your URL. Choose MMSP manually. A protocol you pick wins over detection, so an endpoint whose protocol you know never has to be probed.

If detection finds nothing, the suffix turns amber and a message says "Could not detect the protocol. Please check the API key and the base URL." The endpoint reports each probe's outcome for debugging.

Detection never blocks a save. If you select **Add** or **Save** while neither the model nor its group sets a protocol, detection runs first and the button reads **Detecting…**. A hit is saved without a message. If nothing is found, the model is still saved, on OpenAI Chat Completions, with the message "Protocol not detected; saved as OpenAI Chat Completions".

### How probing works

- The OpenAI Responses, Anthropic Messages, and OpenAI Chat Completions probes send `POST` requests with `{}` bodies. A protocol-specific validation or authentication error can identify the route without a model ID. A `404`, `405`, HTML page, or generic gateway authentication error provides no evidence.
- Google GenAI sends `GET /v1beta/models?pageSize=1` and requires a successful Google model list response. If an API key is available, the probe sends it in `x-goog-api-key`. For Vertex service account credentials, select Google GenAI manually. The service account JSON stays local during detection.
- The OpenAI probes send API keys in `Authorization: Bearer`. The Anthropic probe uses `x-api-key` and `Authorization: Bearer` for the key and also sends `anthropic-version`.
- The server uses the key entered in the dialog, the model's stored key, or the group's stored key, in that order. Each probe can fall back to the corresponding environment variable at the client's default URL. Use `OPENAI_API_KEY` for `https://api.openai.com/v1`, `ANTHROPIC_API_KEY` for `https://api.anthropic.com`, and `GEMINI_API_KEY` for `https://generativelanguage.googleapis.com`. With no key available, the server probes anonymously.
- Nothing is inferred from the model id in these groups. Typing `claude-sonnet-5` into a custom group does not select the Anthropic client or its `ANTHROPIC_*` key: custom groups fall back to `openai-chat`, and the API key hint follows that. Vendor and gateway groups are not affected: their models route by id or by the protocol stored on the group.
- Entries created before detection existed keep `client_type = "openai"`, which is still an alias of `openai-chat`. They are rewritten only when you pick a protocol or a detection applies. An older, non-standard protocol value is shown read-only: "Protocol: {t} (kept as configured; not editable)".
- Detection is available as `POST /api/projects/:id/models/detect` (owner only); see [Server API](/server-api).

## Detect vision support

When adding a model, open **Details** and select **Detect** next to **Vision support** or **Audio input**. The vision check sends a small PNG. For audio, first select a protocol that carries audio, such as OpenAI Responses, Google GenAI or MMSP. The audio check sends a generated WAV tone. It uses neither your microphone nor your files.

A successful check turns the switch on. An explicit rejection turns it off. An inconclusive reply, authentication error or network failure leaves your choice unchanged.

> [!NOTE]
> Each check uses the model's credentials and may incur a charge. Only clicking **Detect** sends a sample. Saving the model skips these checks.

## Set API keys

A group holds one key, the **group key**, and every model in the group without a key of its own uses it, as long as the model goes to the group's endpoint. A key set on one model is that model's own and wins over the group key.

- **A whole group.** Paste the key on the provider's page and select **Connect**, enter it in [Group settings](#group-settings), or let [Connect an account](#connect-an-account) write it. Each way it becomes the group key; a key set on one model is not touched.
- **One model.** In the model's settings, enter the key in **API key**. Once saved, the key is shown masked; leave the field empty to keep it, or select **Clear stored API key** to remove it, after which the model uses the group key again. A model that uses the group key shows it masked as well.
- **Another endpoint.** A key belongs to the endpoint it was issued for: the group key reaches a model only when the model has no base URL of its own, or its own base URL has the same origin (scheme, host and port) as the group's. OpenCode Go's Anthropic Messages models, on another path of the group's host, take it. A model pointed at another host does not and needs a key of its own, such as one OpenRouter model sent through a proxy, or **Custom**'s preset Atria Dawn, which carries its own endpoint, so a **Custom** key never reaches its host. Such a model's row reads **No key**, and the key field in its settings says the group key does not apply.
- **No key.** A model with neither its own key nor a group key that reaches it uses an environment variable on the server **only when no base URL is set on the model or its group, or the one set is its client's own default endpoint** (see [Provider credential variables](/configuration#provider-credential-variables)). The MMSP client it routes to reads its own `*_API_KEY`, and with no base URL its `*_BASE_URL` as well, so the key and the endpoint both come from the server's environment. A new Project gives the seven first-party groups no base URL: DeepSeek, Google, OpenAI, Anthropic, Z.AI, Moonshot and MiniMax. To reach a vendor's second host (bigmodel.cn, moonshot.ai), a proxy or Bedrock with an environment key, leave the base URL empty and set the vendor's `*_BASE_URL` beside the key; once you type any other base URL in the group's or the model's settings, its models need a key in the file. A **Custom** or user-created model with no base URL anywhere reads its protocol client's pair, `OPENAI_*` for the OpenAI-compatible protocols, and its requests go to that client's default endpoint (`https://api.openai.com/v1`) unless `OPENAI_BASE_URL` is set; the dialog names the endpoint beside the key field. A **vLLM** model reads vLLM's own pair, `VLLM_API_KEY` and `VLLM_BASE_URL`, and never `OPENAI_*` (see [Connect a local or self-hosted endpoint](#connect-a-local-or-self-hosted-endpoint)). Every other model with a base URL needs a key of its own or its group's: the gateway groups (TokenDance, OpenRouter, Fireworks AI, SiliconFlow, Atlas Cloud, Runcrate, OpenCode Go, the Qwen gateways), Penguin Go, ModelScope, and any model or group you point at an endpoint. A Session, a connection test or a group speed test on a keyless row there fails with "has no API key" instead of borrowing `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`. A model on the `mmsp` or `openai-chat-vllm-adapter` protocol with a base URL and no key is sent no key, the way a server started without one is called; the vLLM client sends vLLM's placeholder key `EMPTY`. The provider's page and the model's settings show when a key is read from an environment variable; see [Built-in provider groups](#built-in-provider-groups).

A key you type is stored in the hidden Project config file, which has mode 0600. The Web App always masks it.

### Connect an account

Three built-in groups can get their key for you: TokenDance, Penguin Go and ModelScope. Their page has **Sign in**. Once the group holds a group key, however the key got there (a key set on one model does not count), it shows **Connected** instead, which opens a menu:

- **Sync models**, on Penguin Go only; see [The Penguin Go group](#the-penguin-go-group);
- **Reconnect**, which runs the flow again for a fresh key or another account;
- **Disconnect**, which deletes the group key after a confirmation. Models that use the group key stop working; models with a key of their own are unaffected. **Sign in** is back right away, and the balance disappears unless it is pinned.

Members see the masked key, without the menu. The key the connection gets becomes the group key, and a model with a key of its own keeps it.

1. Open the provider and select **Sign in**.
2. Select **Open authorization page**. The provider's authorization page opens in a new tab.
3. Authorize there. The dialog, which shows "Waiting for the authorization to finish in the other tab…", reports the result on its own.

TokenDance creates a **new** key on your account; it does not read a key you already have. The provider sends the browser back to PenguinHarness, which exchanges the one-time code and saves the key. If the page cannot redirect back, for example because the browser cannot reach the server at the address it was given, select **Page can't redirect back? Enter the code by hand**. The authorization page then shows a one-time code instead of redirecting.

1. Paste the code into **Authorization code**.
2. Select **Submit code**.

Penguin Go differs in four ways:

- The server polls Penguin Go for the result, so this group has no manual-code mode.
- Once the group is connected, **Sync models** in the **Connected** menu reads the platform's catalog again; see [The Penguin Go group](#the-penguin-go-group). **Reconnect** stays available, so you can switch to another platform account.
- A key the platform reports as invalid or revoked reopens authorization on the **Models** page.
- If writing the delivered key locally fails, the server keeps that one delivery for a short while, so the write can be retried without authorizing again.

ModelScope differs in three ways:

- Authorization does not go through ModelScope's own pages but through an **authorization bridge**. The bridge holds ModelScope's client secret, runs the OAuth exchange on PenguinHarness's behalf, and hands back an access token that calls api-inference directly. The bridge's address comes from the server-side `MODELSCOPE_BRIDGE_URL` environment variable; see [Environment variables](/configuration#environment-variables).
- The authorization page's address is the bridge's, opened as given, rather than assembled here the way Penguin Go's is. This group likewise has no manual-code mode.
- The access token **expires**; PenguinHarness stores the refresh credential on the server and silently renews before model requests. Select **Reconnect** only when the refresh credential is missing or no longer valid.

Keep in mind:

- Only the Project owner can connect. With TokenDance, only their own signed-in session can finish it, which in practice is the tab the dialog is open in. The redirect itself is received without a session, because the browser the provider sends back is not always the one you started in, but it only hands the code over: nothing is exchanged and no key is saved until the dialog asks for the result.
- The whole exchange runs on the server. Neither TokenDance's PKCE verifier, Penguin Go's device secret, nor ModelScope's code and device secret ever reaches the browser, and the new key goes straight into the model table without passing through it. ModelScope's client secret is never in PenguinHarness at all; only the bridge holds it.
- An authorization flow waits for at most ten minutes. ModelScope delivers an access token / refresh token pair: the access token is written as the group key, while the refresh token stays only in the server DB and is never returned to the frontend or written to the Project config.
- A delivered key is handed over only once. Penguin Go and ModelScope both keep that one delivery briefly if saving it locally fails, so the write can be retried without authorizing again. ModelScope leaves nothing to clean up in ModelScope's console — what it returns is a token for your own account, not a newly minted key.
- TokenDance hands over the new key only once. If saving it fails, authorize again and delete the unused key in the provider's console.
- A TokenDance key carries PenguinHarness's app URL from the [App attribution](#app-attribution) table, so calls made with it stay attributed even from another tool.

### Account balances

TokenDance, Penguin Go and DeepSeek report the balance of the account a key belongs to. Once one of these groups has a key, its page shows the balance in the currency chosen in the [Cost Center](/usage), converted at the same fixed rate of 7 as prices. The balance is always read with the **group key**: keys set on single models never count, so models holding different keys do not change it. Without a group key, DeepSeek uses the server's `DEEPSEEK_API_KEY`, which its models already use (see [Set API keys](#set-api-keys)), while the group has no base URL or DeepSeek's own `https://api.deepseek.com`; setting any other base URL ends it. TokenDance and Penguin Go require a stored group key. The key goes only to the provider the group is connected to: while the group's requests go to another address, through its own base URL or the server's `DEEPSEEK_BASE_URL`, no balance is requested. An account holding several currencies shows their sum: ¥110 and $5 read `¥145`, or `$20.71`. The server asks the provider with the key, so the key never reaches the browser.

Penguin Go reads `/api/me/by-key` at the origin of the group's base URL: `https://go.penguin.ooo`, the secondary domain `https://token.penguin.ooo`, or the `PENGUIN_GO_ORIGIN` used for authorization. Requests do not switch domains automatically. Its CNY ledger balance is converted to the display currency in PenguinHarness. The page asks once when you open the provider; there is no periodic refresh until the balance is pinned.

- Select the amount to open its menu of three lines: **Pin to bottom-left** (**Unpin** once pinned), **Refresh balance**, which reads the balance again, skipping the minute for which the server keeps an answer, and "Updated: YYYY-MM-DD HH:mm", when it was read, in your local time.
- A balance that cannot be read is not shown. **Check balance** in the provider's **…** menu asks again and says why. A pinned one shows "—" instead, and its menu's last line reads "Update failed:" with the reason. A group whose requests go to another address shows none either, and **Check balance** says that no balance is requested.
- **Pin to bottom-left** keeps the balance next to your name at the bottom left of the sidebar, in the same currency; **Unpin** takes it away. One balance can be pinned at a time: pinning another replaces it. The pin is saved with your account, not in the browser, and members can pin too. The pinned balance is read when the app loads and every five minutes after that.

The balance is read with `GET /api/projects/:id/models/balance?provider=<group>`, which every member of the Project may call.

## Group settings

To open a group's settings, select **Provider settings…** in the provider's **…** menu, or **Change key** on its page. Only the Project owner sees them. The dialog edits the connection the group's models share: an API key, a base URL and a protocol, stored in the group's `[providers.<group>]` table.

The Project config file is the only source of these values. Each field resolves on its own, and the first value found wins: the model's own, then the group's, then none, which leaves it to the client: its default endpoint, routing by model id, and the environment key where [Set API keys](#set-api-keys) allows it. The built-in catalog is a reference, not a layer: a new Project's file already stores each gateway's endpoint and protocol in these settings, and the catalog is never read when a request is built. A model that leaves a field empty therefore follows the group, and a value set on the model applies to that model only. The group key goes only to the models on the group's endpoint; see [Set API keys](#set-api-keys).

The fields show what the group stores:

- **API key**: the group key, the one connecting also writes. A stored key is shown masked, with the time it was set; leave the field empty to keep it, or select **Clear the provider key**. Where the variable the group's client reads is set (see [Set API keys](#set-api-keys)), the placeholder says it is used when the field is empty; typing a base URL other than the client's default endpoint removes the hint, since the environment's key goes only there. With neither a stored key nor such a variable, the placeholder reads "Leave blank to use no API key" where the group's client calls its endpoint without a key (vLLM, or a self-hosted MMSP server, but not Penguin Go's relay), and "Enter an API key" elsewhere. The provider's key console link is beside the label.
- **Custom base URL**: when empty, the placeholder reads "Leave blank to use the default base URL", and the group's models with no base URL of their own go to their client's default endpoint. Where the field is required (see below), it shows the base URL the group stores; empty, it reads "Enter a base URL" and cannot be saved. **Restore defaults** brings the whole group back to the catalog's endpoint. **Detect** beside the field probes the field's URL, else the stored one, with the key in the field, else the group key; with neither URL it is unavailable. See [Detect a custom model's protocol](#detect-a-custom-models-protocol).
- **Protocol**: the first option, **Up to the model**, leaves the protocol to each model or, failing that, to routing by model id; the others are the generic protocols. A protocol stored on a model takes priority over the group's default. Penguin Go has no protocol menu and no **Detect**: its protocol is fixed to MMSP, which the line under the base URL names; see [The Penguin Go group](#the-penguin-go-group).

**Model list**, below the fields, opens the provider's model list in a new tab. **Custom** and groups you create have none.

Saving sends only the fields you changed and detects nothing, with one exception: in **Custom** or a group you created, a base URL saved with protocol **Up to the model** while no model in the group sets its own is detected once first. In those groups the base URL is required while a model in the group has none of its own.

The same settings are available as `penguin config model add --provider <group>` without `--model-id`, and `penguin config model list` shows them (see [CLI Reference](/cli#penguin-config)); the API is `PUT /api/projects/:id/models/providers/:provider` (owner only).

## Set the default model

A new Project starts without a default chat model. If a chat model already has a key, including one from the server environment, **Default model settings** opens when you enter the Project. Otherwise, follow the guide to connect a provider or enter a key.

When you first connect **Penguin Go** or **TokenDance**, Penguin selects DeepSeek Flash for new chats if the Project has no default. Penguin Go uses `deepseek-flash` and TokenDance uses `deepseek-flash-latest`. If you already use another model in that group, you keep it. If your default belongs to another group, Penguin asks before switching.

Select **Switch** to move speech recognition, speech synthesis, web search and page reading to the new group's DeepSeek models, including tools you assigned manually. If a tool has no compatible model in the new group, it keeps its current setting. **Keep current** leaves both chat and tools unchanged.

On first connection, if you had no default or already used that group for chat, Penguin fills only unassigned tools. Review or change these choices under **Used by default** on the **Models** page.

- On the **Models** page, select **Used by default** and choose the **Default chat model**. Each choice is saved as you make it.
- Or select the model's row to open its settings, then select **Set as default** and confirm. Setting the default also saves any unsaved changes in the dialog.

The first model added to a table without a default becomes the default automatically.

**Used by default** also holds the models used for the multimodal jobs (text generation, image generation, image understanding, video generation, speech recognition and speech synthesis) and the tools (web search and reading a web page). Each picker lists only the models that can do that job. Project settings › **Multimodal models** shows the same rows. In the settings of a model that cannot chat, such as a speech, search or image model, **Use model** chooses it for every job it can do, after you confirm, and names the ones it took; once it is used for all of them, the button reads **Stop using model**.

A row's **Default** tag marks the default chat model. Its **In use** tag marks a model chosen for a multimodal job or a tool; hover the tag to see which. A chat model can carry both. The vision model has its own tag.

### Set the vision model

A model without vision cannot see images. When it reads an image with `read_file`, a vision model describes the image for it. There is none by default.

Under **Used by default** or in Project settings › **Multimodal models**, choose the model for **Image understanding**. Only models with **Vision support** on are listed.

The vision model's role is cleared when that model is deleted or its vision is turned off. For a model with `vision = false`, such as `deepseek-v4-pro`, the text-only member of the DeepSeek group, images from the conversation are saved to the Session scratchpad and handed over as a file path in the text. `read_file` passes an image to the vision model for a description instead of returning it. See [Tools & Approval](/tools).

## Test a connection

In the model's settings, open **Key, address and advanced settings** and select **Test** (owner only). The test uses what is in the dialog right now, including a key you typed, the base URL, the protocol, and the **Fast mode** switch, so problems show up before you save. The result reads "Connected ({ms} ms)" or "Failed: {msg}".

### Measure speed

To compare the models in a group:

1. Open the provider, and in its **…** menu select **Speed test**.
2. Select **Start**.

PenguinHarness sends one real request to each model in turn, which uses a small amount of your API quota, and shows the result in the **Speed** column:

- for a chat model, the time to first token, in milliseconds: green under 1000, yellow up to 3000, red above;
- for a chat model, the output rate, in Tokens per second: green at 40 or more, yellow at 15 or more, red below;
- for a model that cannot chat, how long its request took. A speech recognizer transcribes a short spoken sentence, a speech synthesizer reads a word aloud, a search model runs one search, a page reader fetches one page, and an image model draws one small picture.

A video model is not tested and its row says **Not tested**: a video takes minutes and costs more. Neither is a model that cannot chat when nothing in the Project uses it.

While the test runs, **Stop speed test** at the provider's top right stops it: the model being measured finishes, no further request is sent, and the results so far stay. Results stay only on the page and are gone after a reload.

## Add new models and restore defaults

PenguinHarness updates can add preset models to the built-in catalog. While the catalog has presets the Project lacks, the Project owner sees:

- one more update counted beside **App Center** in the sidebar, and **1 update** on the **Models** tile in it, however many models are new;
- a button in the page header that says how many there are, such as **Add 3 new models**.

The button opens a confirmation, which lists the models it will add; **Add new models** adds them. **Dismiss** in the same dialog takes away these marks until a later catalog change. The button then waits behind the **…** of the header while there are models to add.

Adding:

- adds the catalog's presets the Project does not have, deleted ones included and retired rows excepted (see [Preset models](#preset-models)). An added model carries the catalog's facts, and a protocol or endpoint only where its own differs from its group's in the catalog, as in a new Project: a group you pointed at a proxy takes its new models along. Where the group's settings lack a field, because you cleared it or an upgrade could not move it there, the added model stores the catalog's value for that field itself, so it never falls to the client's default endpoint or protocol with the group key;
- writes a built-in group's settings from the catalog only when the Project has neither models nor settings for that group, as for a group new to the catalog;
- writes the promotions of the added models;
- never changes a model the Project already has: its prices, context window, vision flag, display name, protocol and promotion may be your own edits. Models and groups you added, existing group settings, API keys and the default and vision models are left alone as well.

A catalog correction to a model the Project already has, such as a new price or context window, therefore reaches it only through **Restore defaults** or by editing the model.

**Restore defaults**, in the **…** menu of the page header and always available to the owner, gives the Project the model configuration a new Project gets and keeps only the API keys. It asks for confirmation first and cannot be undone.

- The models become the catalog's presets in catalog order, with the catalog's context window, prices, vision flag, protocol and endpoint. Display names, **Max output tokens** and fast mode you set are cleared, and presets you deleted come back.
- Every model that is not a preset is deleted: the models you added, in any group, and those an earlier version added that the catalog has since dropped, retired rows included. Groups you created are deleted with their settings and key.
- Built-in groups' settings return to the catalog's base URL and protocol: **Custom**'s base URL is cleared, and **vLLM**'s goes back to `http://127.0.0.1:8000/v1`.
- Promotions return to the catalog's.
- As in a new Project, no default model and no vision model are set.
- The API keys of built-in groups and of preset models stay where they are. A built-in group with no group key gets one when every model in it that holds a key, deleted ones included, holds the same one and the group key would reach all of them; the models drop their copies. Other keys on deleted models go with them.
- Penguin Go is reset like every other group, so the models the platform added beyond the presets and the platform's promotions go too. **Sync models** in the group's **Connected** menu brings them back; see [The Penguin Go group](#the-penguin-go-group).
- Usage recorded on a deleted model that new Projects were once given as their default, such as `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp`, stays priced: the catalog keeps its list price for that. The cost center reports usage on any other deleted model as uncosted, as it does after you delete a model yourself.

Both actions run on the server, as `POST /api/projects/:id/models/sync-presets` with `mode` `add` or `restore` (owner only).

## Thinking levels

The thinking level sets how much the model reasons before it answers. There are six levels: `none | low | medium | high | xhigh | max`. Each agent has a default, `model.thinking_level` in `system_config.yaml` (see [Agent config](/configuration#agent-config)). A new agent starts at `medium`.

Each picker offers only the levels its model tells apart. MMSP derives them from what the model's client actually sends: levels that send the same thing upstream are listed once, and `none` is listed only where it turns thinking off, so it always reads **off**. A stored `none` on a model that cannot turn thinking off shows as the lowest level the model runs it as. A custom model gets its levels the same way, from its model id and protocol. A model that can only turn thinking off or on reads **Off** / **On**; a model with fewer than two levels shows no picker. A Penguin Go model lists the levels of the model it serves. The Agent settings page is not tied to a model, so it offers `low` through `max`.

A stored level the model does not list displays as the level it applies as there, for example `medium` as `high` on DeepSeek V4. The request still carries the stored level, and nothing stored is rewritten.

Every level is labeled with the value it sends, so the label names exactly what goes on the request.

- `max` is the deepest tier. Each client maps it to the deepest effort its vendor accepts and falls back silently where there is no such tier, so picking it never fails. On Gemini and MiniMax M3 it lands on the same effort as `xhigh`.
- For MiniMax M3, `none` maps directly to `reasoning.effort = "none"`.
- GPT-6 Astra, GPT-6.1 Sol, GPT-6.2 Astra, GPT-6.2 Sol and GPT-6.3 Astra reject the `none` effort: `none` maps to `low`, and `low` through `max` keep their values.
- MiniMax M3.1 Flash and M4 always reason: `none` maps to `low`, and `low` through `max` keep their values.
- GLM-5.3 and GLM-5.4 always reason and accept only `low`, `high` and `max`: `none` maps to `low`, `medium` to `high` and `xhigh` to `max`.
- For Gemini 4 Argon on Google's official client, `none` maps to `low`, and `xhigh` and `max` map to `high`. `low`, `medium` and `high` keep their values; omitting the level preserves Google's default `medium`.
- For Gemini 4 Neon on Google's official client, `none` maps to `low` and `max` to `xhigh`. `low`, `medium`, `high` and `xhigh` keep their values.
- DeepSeek V4 accepts `low`, `high` and `max`, and folds `medium` and `xhigh` into `high` on its side. Pick `max` for DeepSeek's deepest effort.

### Narrow a model's levels

In a model's settings, **Thinking levels** under **Key, address and advanced settings** lists the levels derived for the saved model. Turn levels off to keep them out of every picker for that model; at least two stay on. With all of them on, nothing is stored. The choice narrows the pickers only, never a request, and is saved as `thinking_levels` on the model's entry. **Restore defaults** clears it. After changing the model id, group, protocol or base URL, save first: the levels follow the saved connection.

### Chat Completions models

Many Chat Completions endpoints reject a thinking parameter (`reasoning_effort`), so a model on the Chat Completions protocol sends one only once it is opted in. A preset row is opted in where MMSP has verified that its endpoint accepts the parameter. A model you add yourself starts with no thinking parameter and shows no picker: in its settings dialog, **Thinking levels** starts with nothing ticked, and ticking at least two levels opts it in. Until then no level goes out for that model, whatever an agent, a conversation or the Project default has stored.

### In a new chat

The picker next to the model selector changes the selected agent's default right away. It applies from that agent's next conversation.

### In a conversation

The picker shows the level this conversation uses, which starts as the agent's default.

- A level you pick is saved on the conversation and applies from the model's next request. It never changes the agent's default.
- Changing the level mid-conversation invalidates the model's cached context, which raises cost.
- If the conversation has history, a **Switch thinking level** dialog offers **Compact, then switch**, which is cheaper, or **Switch anyway**. Compacting first is not available while the conversation is still working.

To change an agent's default in its settings, see [Runtime tab](/agents#runtime-tab).

## Fast mode

Fast mode sends a model's conversation requests to the provider's faster serving tier, at premium prices. It is off by default, and existing configs are not affected.

Turn fast mode on or off per model in one of three ways:

- The **Fast mode** switch in the model dialog
- `--fast-mode` / `--no-fast-mode` on `penguin config model add`
- `fast_mode = true` in the entry

Turning it on asks for confirmation first, because it changes what the model costs. A model with fast mode on shows the **Fast** tag.

With fast mode on, conversation requests carry MMSP's `fast_mode` flag:

- OpenAI-protocol clients (MiniMax's official client included) and Gemini's official client send `service_tier: "priority"`.
- Anthropic-protocol clients send `speed: "fast"` with the fast-mode beta header.

Fast tiers are billed at the provider's premium prices: MiniMax charges 1.5x its standard rate, and OpenAI and Anthropic publish separate premium rates.

> [!WARNING]
> The recorded per-Token prices do not change, so costs shown for fast-mode usage are underestimated unless you raise the entry's prices.

### Which models offer it

Whether a fast tier exists depends on the MMSP client a model routes to, not on the model entry. The switch appears only where that client actually sends the parameter:

| Routed client | Fast mode |
| --- | --- |
| OpenAI protocol (`openai-official`, `openai-responses`, `openai-chat`, `openai-chat-vllm-adapter`), `minimax-official`, `google-official` (Interactions API) | sent as `service_tier: "priority"` |
| Anthropic protocol (`anthropic-official`, `ant-messages`) | sent as `speed: "fast"` plus the beta header |
| `zai-official`, `moonshot-official`, `deepseek-official`, `google-genai`, OpenAI embeddings | rejected — no toggle |
| `mmsp` | forwarded to the MMSP server, whose upstream client decides — no toggle |
| `anthropic-official` on Bedrock, or a Claude 4.6, Sonnet 5.5, Haiku 5.5 or Fable 5.1 id | rejected — no toggle |
| `minimax-official` for a MiniMax M3.1 Flash or M4 id, which have no priority tier | rejected — no toggle |

Routing follows the entry's `client_type`; when none is set, the vendor family its `model_id` begins with (`gpt-`, `text-embedding-`, `claude-`, `gemini-`, `glm-`, `kimi-`, `deepseek-`, `minimax-`) names the vendor's official client. The same upstream id can therefore land in different places. A Kimi model added under a gateway group (`client_type = "openai-chat"`) can use fast mode, while the same id routed to Moonshot's official client cannot. A custom model behind your own base URL keeps the switch: it speaks the OpenAI protocol and may well be OpenAI, but a third-party server is free to accept the parameter and serve the standard tier anyway.

Two things the switch cannot check for you:

- Anthropic's fast mode is a limited research preview. Until your organization is granted access, requests return a 429 rate-limit error. The confirmation says so for Anthropic-protocol models.
- The server's environment can route a model somewhere the switch did not anticipate: `CLIENT_TYPE` names the client of every entry without a `client_type`, and `ANTHROPIC_BASE_URL` gives Claude entries without a base URL their endpoint (a `bedrock://` one has no fast tier).

> [!NOTE]
> If a request still reaches a client that rejects `fast_mode`, MMSP refuses it before any network request. The conversation ends that turn immediately with the provider's message and a pointer to the setting. A rejection that will always repeat is never retried.

An entry that stores `fast_mode = true` on a model that cannot serve it keeps its switch in the dialog, marked unsupported, so you can always turn it off.

The connection test sends the dialog's current fast-mode state, so **Test** shows a fast-mode rejection before you save. Background requests, such as Session title generation and the images the vision model reads for `read_file`, never use fast mode. Only the conversation's own requests do.

## Connect a local or self-hosted endpoint

A local inference server can join a Project in two ways.

### Add the model to the vLLM group

Add the model to the **vLLM** group. A new Project's group settings store the protocol `openai-chat-vllm-adapter` and the base URL `http://127.0.0.1:8000/v1`, where `vllm serve` answers when it runs on the same machine with its default port. For a server elsewhere, change the base URL in the group's [settings](#group-settings), once for every model, or on the model. A server started without `--api-key` needs no key: a keyless model is sent vLLM's placeholder key `EMPTY`. For a server started with one, set its key the same way. The group never reads `OPENAI_API_KEY` or `OPENAI_BASE_URL`; a model with no base URL anywhere reads `VLLM_API_KEY` and `VLLM_BASE_URL` instead. **Restore defaults** sets the group's base URL back to `http://127.0.0.1:8000/v1`.

The group ships eight preset models at a price of 0:

- `Qwen/Qwen3.8-Flash-Next`
- `Qwen/Qwen3.8-27B`
- `Qwen/Qwen3.6-35B-A3B`
- `Qwen/Qwen3.5-0.8B`
- `Qwen/Qwen3.5-9B`
- `deepseek-ai/DeepSeek-V4-Pro`
- `deepseek-ai/DeepSeek-V4-Flash`
- `deepseek-ai/DeepSeek-V4-Flash-Vision-Exp`

Their context windows are each model's native length: 262,144 for the Qwen models, 1,000,000 for the DeepSeek V4 models.

### Add a custom entry

Add a `custom` model with:

- `client_type = "openai-chat"`
- `base_url` pointing at the server, for example `http://127.0.0.1:8000/v1`
- the served model name as `model_id`
- `api_key`: the server's key, or any placeholder if it checks none — the environment's `OPENAI_API_KEY` does not cover a server of your own

Protocol detection settles on `openai-chat` for such servers, and the base URL field's suffix menu selects it by hand.

### Make a local server run smoothly

Whichever way you add the model, check two settings:

- **Enable tool calling on the server.** For vLLM, start the server with `--enable-auto-tool-choice` and the `--tool-call-parser` for your model, for example `hermes` for Qwen or `llama3_json` for Llama 3.x. Without them, tool calls arrive as plain text and the agent loop cannot run anything.
- **Set the entry's `context_window` to the server's real window.** For vLLM, that is the `--max-model-len` value, for example `32768`.

The per-request output limit and the compaction threshold both follow this window. Requests limit `max_tokens` to what the window still fits, and compaction runs before the window overflows, so you do not need to tune `max_tokens` by hand.

> [!NOTE]
> If the field is left unset, the per-request output limit and compaction both assume a 128000 window, so a server with a smaller real window rejects requests.

## Built-in provider groups

The table below lists the built-in groups and, for the seven first-party groups, which a new Project gives no base URL, the environment variable their models use when neither the model nor the group has a key and no base URL other than the vendor's default endpoint is set; the other groups use none (—). The catalog source is `packages/server/src/model-catalog/`. Each variable also has a `_BASE_URL` variant, for example `ANTHROPIC_BASE_URL`. The **Models** page lists the groups in this order, followed by the groups you create. The gateway groups carry a base URL, so their rows **never fall back**: a gateway's protocol client reads `OPENAI_*` (or `ANTHROPIC_*`), which holds your vendor key, and that key is not sent to it (see [Set API keys](#set-api-keys)).

| Provider | API key env var | Notes |
| --- | --- | --- |
| tokendance | — | The recommended group. OpenAI-compatible gateway, preset base URL `https://tokendance.space/gateway/v1`; model ids are bare, with no vendor prefix (e.g. `glm-5.3`, `kimi-k3`); pricing is the gateway's own CNY rates, several of them currently discounted |
| penguin-go | — | Preset MMSP relay group, base URL `https://go.penguin.ooo/api/v1`; sign in on its page to get a key, or enter one there. See [The Penguin Go group](#the-penguin-go-group) |
| opencode-go | — | OpenCode Go subscription gateway. Each model pins its own protocol: Chat Completions or Responses at `https://opencode.ai/inference/go/openai/v1`, Anthropic Messages at `https://opencode.ai/inference/go/anthropic`, and Google Interactions at `https://opencode.ai/inference/go/google`. See [The OpenCode Go group](#the-opencode-go-group) |
| deepseek | `DEEPSEEK_API_KEY` | DeepSeek official |
| openrouter | — | OpenAI-compatible gateway, preset base URL `https://openrouter.ai/api/v1` |
| fireworks | — | Fireworks AI (OpenAI-compatible), preset base URL `https://api.fireworks.ai/inference/v1`; API model ids look like `accounts/fireworks/models/<slug>` |
| google | `GEMINI_API_KEY` | |
| openai | `OPENAI_API_KEY` | |
| anthropic | `ANTHROPIC_API_KEY` | |
| siliconflow | — | OpenAI-compatible gateway, preset base URL `https://api.siliconflow.cn/v1` |
| atlascloud | — | Atlas Cloud (OpenAI-compatible gateway), preset base URL `https://api.atlascloud.ai/v1`; model ids keep their vendor prefix (e.g. `deepseek-ai/deepseek-v4.1-flash`) |
| runcrate | — | Runcrate (OpenAI-compatible gateway for open-weight models), preset base URL `https://api.runcrate.ai/v1`; model ids are the upstream repo names (e.g. `deepseek-ai/DeepSeek-V4.1-Flash`) |
| zhipu | `ZAI_API_KEY` | |
| moonshot | `MOONSHOT_API_KEY` | |
| minimax | `MINIMAX_API_KEY` | `MiniMax-M4`, `MiniMax-M3.1-Flash` and `MiniMax-M3`, each with a 1,000,000-token context window and vision, routed by its id to MiniMax's official Responses client (`minimax-official`); no preset base URL, so requests go to `https://api.minimax.io/v1` unless `MINIMAX_BASE_URL` names another; accepts a Token Plan Subscription Key or pay-as-you-go API key |
| qwen-pay-as-you-go | — | Qwen pay-as-you-go (DashScope's OpenAI-compatible endpoint), preset base URL `https://dashscope.aliyuncs.com/compatible-mode/v1`; resold third-party models keep vendor-prefixed ids (e.g. `kimi/kimi-k3`) |
| qwen-token-plan | — | Qwen Token Plan subscription gateway, preset base URL `https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1`; pricing from each model page's official list price (the preview model has only a quota-multiplier promo, no list price) |
| modelscope | — | ModelScope's OpenAI-compatible api-inference gateway, preset base URL `https://api-inference.modelscope.cn/v1`; ids are the upstream repo names (`deepseek-ai/DeepSeek-V4.1-Flash`, `Qwen/Qwen3.8-27B`); **Sign in** on the group's page authorizes a token for you through an authorization bridge, or you enter one by hand. See [The ModelScope group](#the-modelscope-group) |
| vllm | — | Self-hosted vLLM servers: protocol fixed to `openai-chat-vllm-adapter`, base URL `http://127.0.0.1:8000/v1` in a new Project, eight preset models priced at 0 (see [Connect a local or self-hosted endpoint](#connect-a-local-or-self-hosted-endpoint)) |
| custom | — | Any OpenAI-protocol endpoint; ships one preset, Atria Dawn (Anthropic Messages API at `api.atria-asi.ai`, needs its own key, 256K window, priced at $0 until the vendor publishes prices) |

The OpenAI-compatible gateway groups (openrouter / fireworks / siliconflow / atlascloud / runcrate / tokendance / qwen-pay-as-you-go / qwen-token-plan) go through MMSP's generic OpenAI-protocol clients, whose variable is `OPENAI_API_KEY`; a keyless row there is refused rather than sent your OpenAI key. The same holds for a custom or user-created row with a base URL on itself or its group, unless that is its protocol client's own default endpoint; with none anywhere, it reads its protocol client's pair (see [Set API keys](#set-api-keys)). A vLLM row with a base URL and no key is sent none instead, since a vLLM server checks no key unless it was started with one. ModelScope's credential is an api-inference token, and all three presets pin the generic Responses protocol; a keyless ModelScope row is refused the same way. Where TokenDance also serves a preset on a protocol that carries the thinking level, the row pins that client at the gateway's base URL instead: the vendor's own client (`zai-official`, `moonshot-official`, `minimax-official` or `deepseek-official`), or `openai-responses` or `ant-messages`. Rows the gateway serves only on Chat Completions, and models you add by hand, keep the group's generic Chat Completions client, which sends no thinking level.

- The OpenRouter group uses the Responses client (`client_type = "openai-responses"`) for its chat presets and for any model you add to it, because OpenRouter serves the Responses API at that same base URL for every model it resells. The image presets `google/gemini-nano-banana-3` and `google/gemini-nano-banana-2.1` are the exception: they pin the Images client (`client_type = "openai-image"`) at the same base URL.
- The other gateway presets use the Chat Completions client (`client_type = "openai-chat"`).
- ModelScope is an aggregate gateway like Penguin Go, but all three of its presets use MMSP's generic Responses client (`client_type = "openai-responses"`).
- Either way every gateway carries a base URL, so the credential rule is the same for all of them.
- The OpenCode Go group is the exception: its models use four protocols, so each one pins its own; see [The OpenCode Go group](#the-opencode-go-group).

MiniMax's official client reads `MINIMAX_API_KEY`. The built-in MiniMax preset carries no `base_url`, so it uses `MINIMAX_BASE_URL` when set and `https://api.minimax.io/v1` otherwise; like every other `*_BASE_URL`, the variable is read only for entries with no `base_url` on themselves or their group, and `MINIMAX_API_KEY` also for an entry whose `base_url` is `https://api.minimax.io/v1`.

### The Penguin Go group

`penguin-go` is a built-in relay group. Its preset models use the `mmsp` HTTP client with base URL `https://go.penguin.ooo/api/v1`; the SDK appends `/stream`. Authorization and model sync send `x-penguin-protocol: mmsp` and use the platform's `endpoints.mmsp`. Legacy OpenAI, Google and Anthropic endpoint fields are not required.

Existing Projects switch their Go-managed group and model-level routes to MMSP when loaded, without a network probe, login or new key. User-created groups and Go rows redirected to other servers retain their configuration.

The group's protocol is fixed to MMSP. Neither the group settings nor a model's settings offer another one, and the server and `penguin config model add` refuse one for the group or its models, except a protocol a redirected row already stores, which saves back unchanged.

The group's key comes from signing in on its page; see [Connect an account](#connect-an-account). It is the only key the group uses: `PENGUIN_GO_API_KEY` and `PENGUIN_GO_BASE_URL` are no longer read, so if you set only those, sign in there again or paste the key. Connecting, and **Sync models** in the **Connected** menu, also read the platform's own model catalog:

- Models the platform offers and the Project does not have are added, with their protocol, display name, context window, vision flag, list price and promotion. While the group's settings hold a base URL, an added model stores an endpoint only where it differs from the platform's relay URL, so a group you pointed at a proxy takes it along; with no base URL there, the model stores the platform's in full. They carry no key and use the group key. Pure embedding models are left out.
- Existing models listed by the platform receive its latest list prices, promotions and off-peak schedules, replacing any you edited by hand; a promotion the platform has ended, or a schedule it no longer sends, is cleared. Their ids, display names, context and vision settings, keys and current selections stay as they are. Go-managed routing is refreshed; user-redirected endpoints stay as configured. Models absent from the response keep their prices and promotions, and nothing is deleted. The detailed catalog remains `/api/client/models`, because `/api/v1/models` contains only the basic model list.
- Built-in models of this group that the Project lacks and the platform's catalog does not list, such as Nano Banana 2.1, are not added: **Sync models** says how many there are, and **Add new models** adds them.
- As in every other group, `.project_config.toml` holds the list price, and the promotion and the off-peak schedule live in the server's database. **Restore defaults** resets this group like any other and clears its promotions and schedules; **Sync models** brings the platform's models, promotions and schedules back. If that record is lost, usage is priced at the list price.

The platform quotes peak rates in USD per million Tokens. The group's DeepSeek rows follow DeepSeek's current line-up, `deepseek-flash` and `deepseek-v4-pro`, and the platform sends their off-peak schedule with its catalog: once you connect or sync, their rows and cost records use half price outside Beijing weekday 9:00–12:00 and 14:00–18:00, on top of any promotion. Saving a new price for one of these models drops its schedule along with its promotion, until the next sync. A Project connected before schedules were stored gets them once, as the App starts.

### The OpenCode Go group

The `opencode-go` group presets the latest generation of each tier, including Kimi Code and Pro, Qwen Max and Flash, and Gemini 4 Argon. The [Go model list](https://opencode.ai/inference/go/v1/models) gives the current model IDs and recommended APIs.

- **Protocols.** New Projects store `https://opencode.ai/inference/go/openai/v1` on the group for Chat Completions and Responses, and the native protocol on each model. Messages rows use `https://opencode.ai/inference/go/anthropic`; Gemini 4 Argon uses Google Interactions at `https://opencode.ai/inference/go/google/v1beta/interactions`. The endpoints share the group key.
- **Prices.** Go is a monthly subscription whose usage limits are dollar amounts per model: a monthly allowance, of which at most 20% can be used in five hours and 50% in a week. The rows record the per-token rates a request draws from that allowance, so for this group the cost center shows how much of it you used, not a bill. `gpt-6-luna`, `claude-haiku-5-5`, `grok-4.7` and `qwen3.7-plus` record their base tier, which covers up to 272K, 100K, 200K and 256K input tokens respectively. The DeepSeek models follow DeepSeek's off-peak schedule; see [Prices and promotions](#prices-and-promotions).
- **Opt-in and regions.** Contributor models require consent to training on prompts and completions. DeepSeek may require consent to China-hosted serving. Account permissions and regional availability are controlled by OpenCode.
- **Existing Projects.** **Add new models** adds the new presets without deleting saved older models or changing the default. **Restore defaults** replaces the list with the current presets.
- **Claude tiers.** Go offers Haiku 5.5. Fable 5.1, Opus 5.5 and Sonnet 5.5 are presets in the Anthropic and OpenRouter groups.
- **Session header.** Requests to the group name their conversation in `x-opencode-session`; see [App attribution](#app-attribution).

### The ModelScope group

`modelscope` is an aggregate gateway group: one ModelScope api-inference endpoint behind the preset base URL `https://api-inference.modelscope.cn/v1`. Model ids are upstream repo names, so they keep their vendor prefix (`deepseek-ai/DeepSeek-V4.1-Flash`, `Qwen/Qwen3.8-27B`). A new Project stores the base URL and MMSP's generic Responses client (`client_type = "openai-responses"`) in the group's settings, so its models send inference requests to `{base_url}/responses`. A new Project gets these presets right away; a Project whose rows still store an older protocol gets the catalog's back with **Restore defaults**.

The group's key comes from signing in on its page; see [Connect an account](#connect-an-account). Connecting goes through an authorization bridge, which holds the ModelScope client secret and returns an api-inference access token / refresh token pair, rather than through ModelScope's own pages. Nothing else about the group is special: inference requests go straight to `https://api-inference.modelscope.cn/v1` and never through the bridge. The access token is written into `.project_config.toml` like any other group key, while the refresh token stays only in the server DB. The access token expires, and PenguinHarness silently renews it before model requests; select **Reconnect** only when the refresh token is missing or no longer valid.

The preset rows carry no price. ModelScope bills for api-inference and its model pages publish no read-able rate, so the rows are left unpriced: the models page shows a dash for their price and the cost center reports their usage as uncosted. That is the catalog's way of recording "nobody has looked this up" — see [Prices and promotions](#prices-and-promotions).

### Preset models

The preset catalog includes, among others:

- `deepseek-flash` / `deepseek-v4-pro`
- `MiniMax-M4` / `MiniMax-M3.1-Flash` / `MiniMax-M3`
- `gemini-4-neon` / `gemini-4-argon` / `gemini-3.8-flash`
- `gemini-nano-banana-3` (Google) / `google/gemini-nano-banana-3` (OpenRouter)
- `gemini-nano-banana-2.1` (Google, Penguin Go) / `google/gemini-nano-banana-2.1` (OpenRouter)
- `claude-opus-5-5` / `claude-sonnet-5-5` / `claude-haiku-5-5` / `claude-fable-5-1`
- `claude-opus-5` / `claude-opus-4-8` / `claude-sonnet-5`
- `gpt-6.3-astra` / `gpt-6.2-astra` / `gpt-6.2-sol` / `gpt-6.1-sol` / `gpt-6-astra` / `gpt-6-luna` / `gpt-5.6` / `gpt-5.5`
- `glm-5.4` / `glm-5.3` / `glm-5.3-flash`
- `kimi-k3.1-pro` / `kimi-k3.1-pro-highspeed` / `kimi-k3` (the high-speed variant on Moonshot only)
- `qwen4-max` / `qwen3.8-max` / `qwen3.8-flash`, and `qwen/qwen4-35b-a3b` on OpenRouter
- `seed-2.1-pro` / `seed-2.1-turbo` / `seed-evolving`
- Hy4 with text and image input: `hy4` and `hy4-flash` on TokenDance and `tencent/hy4` on OpenRouter
- `mimo-v2.6-pro` / `mimo-v2.6-flash` / `step-5-preview` / `ling-3.1-flash` (TokenDance)
- `dots-3-note-preview` (free on TokenDance, 512K context)
- `deepseek-ai/DeepSeek-V4.1-Flash`, `Qwen/Qwen3.8-27B`, `Qwen/Qwen3.8-Flash-Next` (ModelScope's api-inference; preset rows with no price)

The list is not exhaustive.

Gemini 4 Argon is preset in Google, Penguin Go and OpenRouter, with a shared input/output context window of 1,048,576 tokens and image input. Google and Penguin Go use `gemini-4-argon`; OpenRouter uses `google/gemini-4-argon`. MMSP's synchronous stream supports up to 65,536 output tokens, including thinking; Google's longer background generation is outside this interface.

Gemini 4 Neon is preset in Google as `gemini-4-neon` and in OpenRouter as `google/gemini-4-neon`, with a 1,048,576-token context window and image input. Both record list prices of $3 input, $15 output and $0.15 cached input per million tokens, with no promotion.

GPT-6.3 Astra is preset in OpenAI as `gpt-6.3-astra` and in OpenRouter as `openai/gpt-6.3-astra`, with a 1,050,000-token context window and image input. Both groups record OpenAI's list prices, the same as GPT-6.2 Astra's: $8 input, $40 output, $0.40 cached input and $10 cache write per million tokens. Both rows also price audio input at $8, and $0.40 cached. The chat input sends them WAV and MP3 clips as audio.

GPT-6.2 Astra and GPT-6.2 Sol are preset in OpenAI as `gpt-6.2-astra` and `gpt-6.2-sol`, and in OpenRouter as `openai/gpt-6.2-astra` and `openai/gpt-6.2-sol`, with a 1,050,000-token context window and image input. Both groups record OpenAI's list prices: Astra $8 input, $40 output, $0.40 cached input and $10 cache write per million tokens; Sol $2, $10, $0.10 and $2.50. Above 272K input tokens OpenAI bills a higher tier, which the catalog does not record.

MiniMax M4 is preset in MiniMax as `MiniMax-M4`, in OpenRouter as `minimax/minimax-m4` and in TokenDance as `minimax-m4`, with a 1,000,000-token context window and image input. MiniMax and OpenRouter record $0.80 input, $3.10 output and $0.05 cached input per million tokens; TokenDance records its own CNY 5 / 20 / 0.3. The TokenDance row runs on MiniMax's own client (`minimax-official`) at the gateway's base URL. Qwen pay-as-you-go lists it as `MiniMax/MiniMax-M4` at CNY 5 / 20 / 0.3.

GLM-5.4 is preset in Z.AI as `glm-5.4`, in OpenRouter as `z-ai/glm-5.4` and in TokenDance as `glm-5.4`, with a context window of 1,000,000 tokens (1,048,576 on OpenRouter) and image input. Z.AI and OpenRouter record $1.40 input, $4.40 output and $0.26 cached input per million tokens. Qwen pay-as-you-go also lists it as `glm-5.4`, at CNY 8 / 28 / 2.

Step 5 is preset in OpenRouter and in Qwen pay-as-you-go, both as `stepfun/step-5`, with a 1,000,000-token context window and image input. OpenRouter records $1 input, $2.70 output and $0.10 cached input per million tokens; Qwen pay-as-you-go records CNY 7 / 20 / 0.7. The Qwen pay-as-you-go rows for Step 5, GLM-5.4 and MiniMax M4 use the generic Chat Completions client, as the rest of that group does: Qwen turns thinking on with its own `enable_thinking` field, which no MMSP client sends.

Qwen 4 35B A3B is preset in OpenRouter as `qwen/qwen4-35b-a3b`, with a 1,048,576-token context window and image input, at the rate of the endpoint OpenRouter quotes: $0.024 input, $0.144 output and $0.0012 cached input per million tokens. OpenRouter routes the id across several providers, some of which charge more.

Gemini Nano Banana 3 is an image model, preset in Google as `gemini-nano-banana-3` and in OpenRouter as `google/gemini-nano-banana-3`. Both record $1.50 input and $30 image output per million tokens, as Nano Banana 2.1 does. Google accepts only the `minimal`, `medium` and `high` thinking levels for it, and MMSP maps every level onto one of them.

- **DeepSeek images.** `deepseek-flash` is V4.1 Flash and reads images; `deepseek-v4-pro` is the V4 Pro 0813 release and is text-only. To send an image, use `deepseek-flash`.
- **Retired rows.** DeepSeek still accepts `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp`, and serves both from V4.1 Flash. They are no longer presets, but the catalog keeps them, together with TokenDance's `deepseek-v4-flash-vision-exp`, as retired rows: a Project that still carries one keeps its display name, until **Restore defaults** deletes it with every other model that is not a preset. A retired row is never added to a Project that does not have it, and a new Project never gets one.
- **OpenAI twice.** The whole OpenAI line-up is listed twice: directly (your own OpenAI key, list prices) and on OpenRouter as `openai/<id>` (the gateway's rates, which follow its running promotions).
- **GLM-5.3 Flash seven times.** It appears directly as `glm-5.3-flash`, under the same id on TokenDance and OpenCode Go, and as OpenRouter's `z-ai/glm-5.3-flash`, Fireworks AI's `accounts/fireworks/models/glm-5p3-flash`, SiliconFlow's `zai-org/GLM-5.3-Flash` and Qwen pay-as-you-go's `ZHIPU/GLM-5.3-Flash`. Every row accepts images: MMSP's Z.AI client (`zai-official`) forwards image parts for this id and `glm-5.4`, every other GLM id refuses them, the TokenDance row runs on that client at the gateway's base URL, and the other gateway rows go through the generic OpenAI-compatible clients, which carry images for any id. What the rows do not share is the price: each records what its own seller charges, so they disagree while a promotion runs.
- **OpenRouter free tier.** The catalog carries the `:free` model variant `nvidia/nemotron-3-ultra-550b-a55b:free` and the `openrouter/free` unified Free Models Router. They cost nothing, but OpenRouter's free-tier rate limits and data policy apply.

### Prices and promotions

- **Three price buckets.** Each model records `cache_read`, `cache_write` and `output` prices in USD per million Tokens. The cost center bills usage against them.
- **Prices by modality.** Those three are the price of text. A row can also price image, video and audio Tokens per bucket, and a billed tool call (a web search, a fetch) per call: an image model's output, a speech model's audio. A modality without its own price is billed at the text price; a tool call without one is not billed. The row shows the text prices the way MMSP's model page reads them: per million Tokens, two decimals from 1 up and three significant digits below. Where a text price is 0 and a modality has one, it shows that one after the modality's name (`audio $30.95`), a per-call price as `$0.000714/call`, and hovering lists every modality price unless the row already shows them all. The model dialog edits them under **Price by modality**, which opens on its own when the row has any. A discount takes the same share off every one of them.
- **Rows with no price.** The pricing block can be absent altogether, which records "nobody has looked this vendor's price up" rather than "free": such a row shows a dash for its price on the **Models** page, and the cost center reports its usage as uncosted. ModelScope's preset rows are the catalog's only ones — ModelScope bills for api-inference, but its model pages are client-rendered and carry no read-able rate. Three zeros would be worse than absent: they would read as the free tier and badge a billed gateway "Free".
- **Base tier only.** Where a vendor's prices step up with input size, the catalog records the base tier. MiniMax M3 records MiniMax's standard pay-as-you-go tier at 512K input tokens or below; above that, every rate doubles, and the priority tier is 1.5x, so long-context and priority usage is underestimated. OpenAI (above 272K), Gemini 3.1 Pro (above 200K) and Claude Haiku 5.5 (above 100K, where every rate is 5x) follow the same convention.
- **DeepSeek off-peak.** The direct DeepSeek rows record the official peak prices and declare DeepSeek's off-peak schedule: outside Beijing time 9:00–12:00 and 14:00–18:00 on weekdays, every bucket is halved. The **Models** page shows a `50% off` tag during those hours, and the cost center bills at that rate.
  - Fifteen resold rows follow the same schedule because their sellers pass DeepSeek's windows through: TokenDance's `deepseek-v4.1-flash`, `deepseek-v4.1-flash-1214`, `deepseek-flash-latest`, `deepseek-v4.1-flash-1017`, `deepseek-v4-flash-0731` and `deepseek-v4-pro-0813`, OpenRouter's `deepseek/deepseek-v4.1-flash`, `deepseek/deepseek-v4.1-flash-1214` and `deepseek/deepseek-v4.1-flash-1017`, Penguin Go's `deepseek-flash` and `deepseek-v4-pro`, and OpenCode Go's `deepseek-v4.1-flash`, `deepseek-v4-flash`, `deepseek-v4-flash-vision-exp` and `deepseek-v4-pro`.
  - TokenDance also runs promotions on four of its six: 20% off `deepseek-v4.1-flash` and 25% off `deepseek-v4.1-flash-1017` at every hour, and 20% off `deepseek-v4-flash-0731` and `deepseek-v4-pro-0813` at peak only; `deepseek-v4.1-flash-1214` and `deepseek-flash-latest` bill the list price. The first two declare the promotion beside their schedule, so their rows add it to the off-peak half (`deepseek-v4.1-flash` shows `20% off` at peak and `60% off` off-peak), and the cost center bills what TokenDance bills. A peak-only promotion cannot be expressed beside the schedule, so the 0731 and 0813 rows price their peak hours at the list rate, 25% above what TokenDance bills.
  - Qwen bills the DeepSeek models it resells on a schedule of its own, half price from 22:00 to 8:00 Beijing time every day. `deepseek-v4.1-flash` in both Qwen groups, and the Token Plan's `deepseek-v4-pro-0813`, declare that one instead, and the tag's tooltip names the windows of whichever schedule the row follows.
  - The stored price is always the peak price, so what is on disk does not depend on the hour a Project was created or synced.
- **Flat promotions.** TokenDance examples include:
  - `ling-3.0-flash` at 65% off
  - `hy4-flash`, `seed-2.1-pro`, `seed-2.1-turbo` and `seed-evolving` at 50%
  - `glm-5.2` at 20%
  - `glm-5.3`, `glm-5.3-flash` and `qwen3.8-max` at 10%

  Gemini 4 Argon's introductory 50% off ended on 2026-11-30. The Google, OpenRouter and Penguin Go rows record the standard $4 input, $20 output and $0.20 cached input per million tokens; any Penguin Go promotion is supplied by the platform on connection or **Sync models**. A Project that received the Google row while the offer ran still has the 50% beside it, and its costs come out at half: change one of the row's prices and save, then set it back, or use **Restore defaults**.

  Gemini 3.8 Flash and 3.6 Flash are 50% off through 2026-12-31, both in the google group and on OpenRouter (`google/gemini-3.8-flash`, `google/gemini-3.6-flash`). A Project created after that day starts at the full price; one that already has the 50% keeps it until you change the price or use **Restore defaults**. Atlas Cloud's `qwen/qwen3.6-35b-a3b` is 25% off. A Project is preset with the **list** price: the server keeps the promotion beside it, in its own database rather than in `.project_config.toml`, and takes it off when usage is priced, so the cost center charges what the seller charges. The model card shows the rate being billed right now as a tag, and the model dialog says **These are list prices. A running promotion takes N% off them; changing a price cancels it**.
- **Your own prices.** Editing a row's price cancels its promotion and takes the discount tag off its row: the figure is then yours, not the seller's.

## The per-Project model table

Each Project's models are recorded in the hidden `.project_config.toml`. Maintain it through the **Models** page or the CLI (`penguin config model add / default / list / remove`, see [CLI Reference](/cli)).

> [!WARNING]
> Do not edit `.project_config.toml` by hand.

Each `ModelEntry` has these fields:

| Field | Meaning |
| --- | --- |
| `provider` | Config group name; paired with `model_id` it forms the unique key |
| `model_id` | Upstream request id |
| `context_window` | Context window (tokens). Load-bearing, not just display: each request's effective output cap and the compaction threshold are derived from it, so requests never ask for more output than the window still fits. Unset (or implausibly small, under 4096): the output clamp and compaction both derive from an assumed 128000 — set the real value for models with smaller windows. The Web dialog writes 1,000,000 when a model that is not in the catalog leaves the field blank (a hand-added entry is a known model, not an unknown window); narrow it when the endpoint serves less. `penguin config model add` writes no default at all when `--context-window` is omitted |
| `max_tokens` | Optional per-model output cap (max output tokens per request). When set it overrides the agent's `model.max_tokens`; unset inherits it. The cap is a ceiling, not the literal wire value: each request sends `min(max_tokens, max_output_tokens, context_window − estimated input − safety margin)`, so small-window models work without hand-tuning it. Omitting the field on a Web full-table save clears it |
| `max_output_tokens` | The model's own output limit (tokens), as its provider publishes it: a fact about the model, like `context_window`, written from the built-in catalog (or a Penguin Go delivery) onto the rows a new Project, **Add new models** and **Restore defaults** store, and once onto the built-in rows of a Project created before the field existed. No request asks for more. Unset: unknown, and only `max_tokens` and the window bound the request |
| `client_type` | MMSP client type: a generic protocol client (`openai-chat` for Chat Completions, `openai-responses` for the Responses API, `ant-messages` for Anthropic Messages, …) or a vendor's official client (`deepseek-official`, `anthropic-official`, …). When omitted, the model follows its group's; with neither, MMSP routes the model id by the vendor family it begins with (`gpt-`, `claude-`, `gemini-`, `glm-`, `kimi-`, `deepseek-`, `minimax-`). Custom endpoints use one of the generic protocol clients the Web dialog offers: those three, `google-genai` (Google's generateContent) or `mmsp` (an MMSP server). The dialog can detect the OpenAI protocols, Anthropic Messages, and Google GenAI. The pre-0.4.2 spelling `openai` is a deprecated alias and is normalized to `openai-chat` when the config is read |
| `display_name` | Display name |
| `vision` | Whether image input is supported, default true |
| `fast_mode` | Optional fast mode (off by default): opts the model's Session requests into the provider's faster serving tier at premium pricing. Only `true` is ever persisted — omitting the field on a Web full-table save clears it. Models without a fast tier reject requests carrying it (see [Fast mode](#fast-mode)) |
| `pricing` | Three price buckets (unit `usd_per_mtok`, USD per million tokens): `cache_read` / `cache_write` / `output` |
| `api_key` / `base_url` | The model's own key and endpoint, both optional; when blank, the model uses its group's (the key only when it reaches the model's endpoint), then its client's environment variables: the key with no base URL or the client's default endpoint, the base URL with none (see [Set API keys](#set-api-keys)) |

The file also holds `default_model`, optionally `vision_model`, the vision model, and each group's settings in `[providers.<group>]` (see [Group settings](#group-settings) and [Project config](/configuration#project-config)). A new Project's file already holds the settings of every built-in group the catalog gives an endpoint or protocol. File shape (illustrative):

```toml
default_model = { provider = "deepseek", model_id = "deepseek-flash" }
vision_model = { provider = "google", model_id = "gemini-3.1-pro-preview" }

[providers.tokendance]
base_url = "https://tokendance.space/gateway/v1"
client_type = "openai-chat"
api_key = "td-..."
created_at = "2026-10-02T08:00:00.000Z"

[[models]]
provider = "deepseek"
model_id = "deepseek-flash"
context_window = 1000000

[[models]]
provider = "custom"
model_id = "my-model"
client_type = "openai-chat"
base_url = "https://llm.example.com/v1"
api_key = "sk-..."
```

## App attribution

Some gateways read a request header that files a call under the app that made it, for their own app rankings, usage reports or routing.

Core decides these headers by **endpoint host** (`packages/core/src/llm/app-attribution.ts`), not by the entry's provider group. An entry filed under custom whose base URL points at such a gateway carries the same headers. Only the entry's own `base_url` counts: an endpoint supplied through `OPENAI_BASE_URL` is resolved inside MMSP, is not visible on this side, and is therefore not attributed.

| Endpoint | Header | Value |
| --- | --- | --- |
| `openrouter.ai` | `HTTP-Referer` | `https://penguin.ooo/` |
| `openrouter.ai` | `X-OpenRouter-Title` | `PenguinHarness` |
| `openrouter.ai` | `X-OpenRouter-Categories` | `cli-agent,personal-agent` |
| `tokendance.space` | `X-App-URL` | `https://penguin.ooo/` |
| `opencode.ai` | `x-opencode-session` | The Session id; a request outside any Session (a connectivity test, a vision probe) sends a fresh id of its own |

Every other endpoint, including every direct vendor and every gateway that reads no such header, receives no extra headers. The OpenRouter and TokenDance headers state the app's identity only. The OpenCode header names the conversation, because that gateway routes and caches each conversation by it and refuses a request that names none; no header carries anything about the user or the agent.

## How it works

### One gateway

All model access goes through one gateway library, [`@prismshadow/mmsp`](https://www.npmjs.com/package/@prismshadow/mmsp) (MMSP, AutoLLMClient). The core defines only a thin `LLMInterface` (see [Interfaces](/interfaces)). Per-provider protocol adaptation happens inside MMSP, so 1000+ online and local models are reachable, including any OpenAI-compatible endpoint. The protocol translation lives in `packages/core/src/llm/generative-model.ts`.

### Model identity

A model's identity is always the `(provider, model_id)` pair. `provider` is a config group name, and `model_id` is the upstream request id, sent to MMSP unchanged. The two are independent fields, and joining them into one string is forbidden anywhere in the pipeline.

Every interface that names a model takes the complete pair: the CLI, the HTTP API and the SDK all reject half a reference instead of completing it. The provider is never inferred from the model id and has no default, because gateways resell vendor models under their upstream ids; a guessed group would send the entry's credential to a vendor nobody named.

Where a model reference is optional (`penguin run` / `chat`, Session creation, scheduled tasks), the choice is between the whole pair and nothing. Omit both halves to use the Project's default model.

### Models and agents

An agent never binds a model. The model is chosen when a Session is created, so the same agent can run different Sessions on different models, and a Session can switch models later: the model picker in the conversation's toolbar compacts the context on the current model and continues the conversation on the new one, or, when the current model is unavailable or the compaction fails, gives the new model the conversation's Trace file path instead (see [Sessions & Traces](/sessions-and-traces#in-session-model-switch)).

The `/model` command instead opens a new conversation on another model, by handoff:

1. It opens a new Session for the same agent on the new model, in the current Workspace.
2. The new Session's first message carries a `[model_switch_from]` block with the source Session's id and its Trace file path.

The history is not injected into the new context. Some models require thinking payloads and `fidelity` when history is replayed, and these cannot cross models. The model reads the Trace file itself when it needs to, and the source Session stays untouched.
