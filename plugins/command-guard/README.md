# Project Security Policy

The deletion dry run asks before a recursive deletion could clear the workspace or reach files outside it. The plugin comes preinstalled. To install it again, search the plugin market for **Project Security Policy**.

Open **Project settings** and select **Security policy**. New Projects enable only the dry run. The policy switch controls both the dry run and the regular expression rules. Disabling the plugin leaves those other rules in effect.

For example, if `case_dir` is empty, the shell can expand `"$case_dir"/*` to the entries under `/`. The plugin asks before the shell starts, even in an allow-all Session. It also checks text sent to a running process through `input_command`. A literal target such as `./build/cache` inside the workspace passes this check. Project denials still apply.

The plugin reads command text and paths without running the command. It recognizes common forms of `rm`, `find -delete`, `Remove-Item` and `rd`. It cannot inspect an external script, follow symbolic links or reconstruct commands sent in fragments. Use a sandbox to enforce filesystem limits.
