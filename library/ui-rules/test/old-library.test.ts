import { describe, expect, it } from "vitest";
import { countOld, lowerOld, moreOld, newHome, oldNames } from "../src/old-library";

describe("what a file takes from the old library", () => {
  it("counts each name, whatever the import looks like", () => {
    expect(
      oldNames(`import { useState } from "react";
import { toastError as say, type Failure } from "@prismshadow/penguin-ui";
import type {
  ToastItem,
  ToastAction,
} from "@prismshadow/penguin-ui";
import { THEME_STORAGE_KEYS } from "@prismshadow/penguin-ui/boot";
export { useSaving } from "@prismshadow/penguin-ui";
import * as old from "@prismshadow/penguin-ui";
const core = await import("@prismshadow/penguin-ui/highlighter");
`),
    ).toEqual([
      "toastError",
      "Failure",
      "ToastItem",
      "ToastAction",
      "boot THEME_STORAGE_KEYS",
      "useSaving",
      "*",
      "highlighter *",
    ]);
  });

  it("reads past the comments between the names", () => {
    expect(
      oldNames(`import {
  Button, // it's a button; "Save"
  /* Modal, Menu */ toastError,
} from "@prismshadow/penguin-ui";
export { a };
import { b } from "@prismshadow/penguin-kit";
`),
    ).toEqual(["Button", "toastError"]);
  });

  it("counts a stylesheet", () => {
    expect(oldNames(`@import "@prismshadow/penguin-ui/theme.css";`)).toEqual(["theme.css"]);
    expect(oldNames(`import "@prismshadow/penguin-ui/fonts.css";`)).toEqual(["fonts.css"]);
  });

  it("leaves examples and other packages alone", () => {
    expect(
      oldNames(`/**
 *   @import "@prismshadow/penguin-ui/theme.css";
 * import { Button } from "@prismshadow/penguin-ui";
 */
const example = 'import { Button } from "@prismshadow/penguin-ui";';
import { Button } from "@prismshadow/penguin-kit";
`),
    ).toEqual([]);
  });
});

describe("the limits", () => {
  const limits = { toastError: 2, useSaving: 1 };

  it("hold the app as a whole, so an import can move to another file", () => {
    const [a, b] = [
      `import { toastError } from "@prismshadow/penguin-ui";`,
      `import { toastError, useSaving } from "@prismshadow/penguin-ui";`,
    ];
    expect(moreOld(countOld([a, b]), limits)).toEqual([]);
    expect(moreOld(countOld([a, b, a]), limits)).toEqual([{ name: "toastError", n: 3, limit: 2 }]);
  });

  it("refuse a name nobody took before", () => {
    expect(moreOld({ Button: 1 }, limits)).toEqual([{ name: "Button", n: 1, limit: 0 }]);
  });

  it("only fall", () => {
    expect(lowerOld({ toastError: 1, Button: 4 }, limits)).toEqual({ toastError: 1 });
  });

  it("say what to write instead where there is something", () => {
    expect(newHome("toastSuccess")).toContain("toast.success");
    expect(newHome("toastStore")).toBeUndefined();
  });
});
