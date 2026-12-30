# Command Guard

Command Guard asks for approval when a recursive deletion could remove the whole workspace or reach files outside it. The server preinstalls the plugin for all Agents, including subagents.

For example, if `case_dir` is empty, the shell can expand `"$case_dir"/*` to the entries under `/`. Command Guard asks before the shell starts, even in an allow-all Session. It also checks text sent to a running process through `input_command`. A literal target such as `./build/cache` inside the workspace passes this check. Project denials still apply.

The plugin reads command text and paths without running the command. It recognizes common forms of `rm`, `find -delete`, `Remove-Item` and `rd`. It cannot inspect an external script, follow symbolic links or reconstruct commands sent in fragments. Use a sandbox to enforce filesystem limits.
