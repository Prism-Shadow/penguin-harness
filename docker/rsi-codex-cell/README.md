# RSI Codex eval cell

The isolated evaluation cell used by `@prismshadow/rsi-adapter` (`--eval-image` /
`RSI_EVAL_IMAGE`). The Codex CLI version is pinned in `VERSION`; build the image from the
repository root:

```sh
sh docker/rsi-codex-cell/build.sh
```

The adapter probes `docker image inspect <image>` and only advertises `eval.run` when the daemon
and that image are both present. Passing a different Codex CLI version requires the same version
in `packages/rsi-adapter/src/drivers/codex/eval.ts` (or an explicit `--eval-image`).
