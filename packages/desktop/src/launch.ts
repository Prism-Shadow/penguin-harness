/** A background launch may be promoted to a normal launch at any point in startup. */
const TRAY_SWITCH = "--start-in-tray";

export class DesktopLaunch {
  private hidden: boolean;
  private show?: () => void;
  private destination: string | null = null;
  private signingIn = false;

  constructor(
    argv: readonly string[],
    private readonly platform: NodeJS.Platform,
  ) {
    this.hidden = this.isTrayRequest(argv);
  }

  private isTrayRequest(argv: readonly string[]): boolean {
    return this.platform === "win32" && argv.includes(TRAY_SWITCH);
  }

  get inTray(): boolean {
    return this.hidden;
  }

  /** A second launch can arrive while the desktop shell bundle is still loading. */
  bind(show: () => void): void {
    this.show = show;
  }

  secondInstance(argv: readonly string[]): void {
    if (this.isTrayRequest(argv)) return;
    this.reveal();
  }

  foreground(): void {
    this.hidden = false;
  }

  /** Do not launch a second copy of the page before the first cookie has landed. */
  beginSignIn(): void {
    this.signingIn = true;
  }

  get waitingForSignIn(): boolean {
    return this.signingIn;
  }

  /** A tray action before the server has an origin is still a navigation request. */
  deferNavigation(target: string): void {
    this.destination = target;
    this.reveal();
  }

  finishSignIn(): string {
    this.signingIn = false;
    const landing = this.destination ?? "/";
    this.destination = null;
    return landing;
  }

  /** A missing or disabled tray must never leave the window unreachable. */
  trayUnavailable(): void {
    if (this.inTray) this.reveal();
  }

  private reveal(): void {
    this.foreground();
    this.show?.();
  }
}
