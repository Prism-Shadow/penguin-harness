/**
 * What an uninstall leaves in place, as its confirmation says it: the plugin's workbench data,
 * which stays unless the person ticks the one unticked box that deletes it too (05 「插件库」,
 * 2026-12-08). Both uninstall confirmations use it — one Agent's (the Agent page's Plugins tab)
 * and the server's, which takes the plugin off every Agent there.
 *
 * - `folders` are the data folders the server measured (PluginDataFolder): each is named with its
 *   path and size, and the box states the total it would delete.
 * - `legacy` is a server older than that rule: its uninstall deletes the data whatever is asked, so
 *   the confirmation says so, as it always did, and offers no box. The server's holders say it by
 *   carrying no data figures.
 * - While the measure is on its way (`folders` null), a line says so; confirming meanwhile keeps
 *   the data, which is the default.
 *
 * The box is the kit's `Checkbox` in a horizontal `Field`, its label beside it.
 */
import { Fragment, useId, type ReactNode } from "react";
import type {
  PluginDataFolder,
  PluginHoldersResponse,
} from "@prismshadow/penguin-library-plugin/types";
import { Checkbox, Field, FieldLabel } from "@prismshadow/penguin-kit";
import { S, formatBytes } from "@prismshadow/penguin-web/internal";

/** What some data folders hold together; `complete` only when every one was counted to the end. */
export interface PluginDataTotal {
  files: number;
  bytes: number;
  complete: boolean;
}

/** The folders' contents summed. */
export function sumPluginData(folders: readonly PluginDataFolder[]): PluginDataTotal {
  const sum: PluginDataTotal = { files: 0, bytes: 0, complete: true };
  for (const f of folders) {
    sum.files += f.files;
    sum.bytes += f.bytes;
    sum.complete &&= f.complete;
  }
  return sum;
}

/** "3 files, 1.2MB" — "at least" when a count stopped early. */
export function pluginDataSize(data: PluginDataTotal): string {
  return S.agentPlugins.dataSize(data.files, formatBytes(data.bytes), data.complete);
}

/** The one box that deletes the data too: the kit's checkbox with its label beside it. */
function DeleteDataBox({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
}) {
  const id = useId();
  return (
    <Field orientation="horizontal" data-disabled={disabled ? "" : undefined}>
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => onChange(next)}
      />
      <FieldLabel htmlFor={id} className="font-normal">
        {label}
      </FieldLabel>
    </Field>
  );
}

/** One Agent's uninstall: the folders it keeps, by path, and the box that deletes them instead. */
export function KeptPluginData({
  folders,
  legacy,
  deleteData,
  onDeleteData,
  disabled = false,
}: {
  folders: readonly PluginDataFolder[] | null;
  legacy: boolean;
  deleteData: boolean;
  onDeleteData: (next: boolean) => void;
  disabled?: boolean;
}): ReactNode {
  if (legacy) return <p>{S.agentPlugins.uninstallWorkbenchData}</p>;
  if (folders === null) return <p className="text-xs">{S.agentPlugins.dataMeasuring}</p>;
  if (folders.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {!deleteData && (
        <>
          <p>{S.agentPlugins.keptDataTitle}</p>
          <ul className="flex flex-col gap-1 text-xs">
            {folders.map((f) => (
              <li key={f.workbench} className="wrap-anywhere">
                {S.agentPlugins.keptDataLine(f.workbench, pluginDataSize(f))}
                {/* On its own line, broken after a separator before anywhere else. */}
                <bdi dir="ltr" className="block font-mono">
                  {f.path.split(/(?<=[/\\])/).map((part, i) => (
                    <Fragment key={i}>
                      {i > 0 && <wbr />}
                      {part}
                    </Fragment>
                  ))}
                </bdi>
              </li>
            ))}
          </ul>
          <p className="text-xs">{S.agentPlugins.keptDataNote}</p>
        </>
      )}
      <DeleteDataBox
        checked={deleteData}
        disabled={disabled}
        onChange={onDeleteData}
        label={S.agentPlugins.deleteDataOption(pluginDataSize(sumPluginData(folders)))}
      />
    </div>
  );
}

/**
 * The server uninstall: what the Agents' copies lose, the data their workbenches keep — summed
 * over the Agents, under each one's `app/data/` — and the box that deletes it instead.
 */
export function ServerKeptPluginData({
  agents,
  deleteData,
  onDeleteData,
  busy,
}: {
  agents: PluginHoldersResponse["agents"];
  deleteData: boolean;
  onDeleteData: (next: boolean) => void;
  busy: boolean;
}): ReactNode {
  const words = S.plugins.installModel;
  // A server older than the keep rule sends no data figures, and its uninstall deletes the data.
  if (agents.some((a) => a.data === undefined)) {
    return <p className="text-xs text-muted-foreground">{words.uninstallCopies}</p>;
  }
  const folders = agents.flatMap((a) => a.data ?? []);
  const keeping = agents.filter((a) => (a.data ?? []).length > 0).length;
  const size = pluginDataSize(sumPluginData(folders));
  return (
    <div className="flex flex-col gap-2 text-xs text-muted-foreground">
      <p>{deleteData ? words.uninstallCopies : words.uninstallCopiesKeep}</p>
      {folders.length > 0 && (
        <>
          {!deleteData && <p>{words.uninstallKeptData(keeping, size)}</p>}
          <DeleteDataBox
            checked={deleteData}
            disabled={busy}
            onChange={onDeleteData}
            label={words.uninstallDeleteData(size)}
          />
        </>
      )}
    </div>
  );
}
