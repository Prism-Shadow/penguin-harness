/**
 * What the update button beside the account says for one state: the short text on the button
 * and the full sentence, with the version, that is its accessible name (and the rail icon's tooltip). Read at call
 * time, never hoisted: `S` is a live binding swapped on locale change.
 */
import { S } from "./strings";
import { updateButtonBusy, type UpdateButtonModel } from "./update-flow";

export interface UpdateButtonCopy {
  text: string;
  sentence: string;
  busy: boolean;
}

export function updateButtonCopy(model: UpdateButtonModel): UpdateButtonCopy {
  const busy = updateButtonBusy(model);
  switch (model.kind) {
    case "available":
      return { text: S.update.buttonAvailable, sentence: S.update.newVersion(model.version), busy };
    case "downloading":
      return {
        text: S.update.buttonDownloading(model.percent),
        sentence: S.update.rowDownloading(model.version, model.percent),
        busy,
      };
    case "ready":
      return {
        text: S.update.buttonReady,
        sentence: S.update.restartToUpdate(model.version),
        busy,
      };
    case "restarting":
      return { text: S.update.rowRestarting, sentence: S.update.rowRestarting, busy };
  }
}
