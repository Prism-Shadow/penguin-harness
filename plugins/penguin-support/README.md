# PenguinHarness Support

The default Project installs this plugin on its PenguinHarness Support agent. You can also install it on another agent from the plugin library. Open a conversation with that agent and choose the Support tab.

With no question yet, the page is a box to ask in. After that it lists the questions; each opens as a conversation where follow-ups stay on the same ticket. A new answer is marked until it was opened. The `penguin-support` Skill reads the official docs and repository before answering. The selected Project model handles each question.

While a question is being researched, its page shows the answer as it is written and what the agent is doing, with a Stop button. The handler saves the answer as soon as the task ends, whether or not the page is open. On a server without live following (the workbench host's `subscribe` and the page SDK `../sdk/workbench.js`), the answer is saved when the question list is next loaded, and the page falls back to polling and shows only the waiting time.

`workbenches/support/` contains a TSX page made of the parts of `@prismshadow/penguin-kit`, which the server compiles, and a TypeScript backend. Installing copies it into the agent's `agent_state/workbenches/support/`; installing again or updating replaces its code while preserving `state.json` and the workbench's version history in `agent_state.git/`, beside the Agent State. Uninstalling removes the workbench and its tickets, just like removing a workbench from the agent; its past versions are no longer listed.
