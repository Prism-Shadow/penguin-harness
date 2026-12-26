/** The desktop shell's window bridge (packages/desktop/src/preload.ts), with the material on. */
export function standInBridge() {
  window.penguinWindow = {
    platform: "darwin",
    bandHeight: 38,
    isMaximized: () => false,
    onMaximizedChange: () => () => {},
    minimize() {},
    toggleMaximize() {},
    close() {},
    placeWindowButtons() {},
    setVibrancy() {},
    isVibrant: () => true,
    onVibrancyChange: () => () => {},
    setAppearance() {},
  };
}
