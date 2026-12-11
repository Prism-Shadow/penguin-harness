/**
 * The QQ scan-to-connect block (features/messaging/qq-scan-connect.tsx): what it renders, and
 * the decision its poll loop makes on each answer (`qqScanStep`, tested by value).
 *
 * - The QR is generated locally and inlined as SVG (no image request can leak the task
 *   handle), drawn by the kit's QRCode: a white plate with its quiet zone, dark modules in both themes.
 * - The scan is offered as a control alone, its explanation disclosed in the setup fold, and
 *   nothing is requested before the user asks; it is gated, with the reason, while the
 *   connection is enabled.
 * - The loop keeps waiting until the scan happens, hands the binding on so the editor adopts it
 *   without a second GET, rides out a transient failure (giving up, and releasing the task,
 *   only after repeated ones), and replaces a lapsed code a bounded number of times.
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { encode } from "uqr";
import type { QQBindingInfo, QQScanPollResponse } from "@prismshadow/penguin-server/api";
import { ApiError, S } from "@prismshadow/penguin-web/internal";
import {
  QQScanConnect,
  QrCode,
  qqScanStep,
  type QQScanTally,
} from "@prismshadow/penguin-library-messaging/web/qq-scan-connect";

const QR_URL = "https://q.qq.com/qqbot/openclaw/connect.html?task_id=t-1&source=&_wv=2";

describe("QrCode", () => {
  it("inlines the code as SVG, generated here rather than fetched", () => {
    const html = renderToStaticMarkup(
      createElement(QrCode, { value: QR_URL, label: S.qq.scanQrLabel }),
    );
    // Generated here, not fetched: nothing in the markup requests an image or names the URL.
    expect(html).not.toContain("<img");
    expect(html).not.toContain("http");
    expect(html).toContain(`aria-label="${S.qq.scanQrLabel}"`);
    expect(html).toContain('role="img"');
    // Every module of the code is drawn: the viewBox is the code's own size (the quiet zone is
    // the kit's white plate around it).
    const { size } = encode(QR_URL, { ecc: "M", border: 0 });
    expect(html).toContain(`viewBox="0 0 ${size} ${size}"`);
  });

  it("is dark-on-white in both themes rather than inheriting the panel's colours", () => {
    const html = renderToStaticMarkup(
      createElement(QrCode, { value: QR_URL, label: S.qq.scanQrLabel }),
    );
    // The kit's QRCode: a white plate with dark modules in both modes (its own style), never a
    // theme-following code, which fails to scan for half the people who try it.
    expect(html).toContain('data-slot="qr-code"');
    expect(html).not.toContain("dark:");
    // Crisp module edges, and enough of them to be a real code rather than a blank plate.
    expect(html).toContain('shape-rendering="crispEdges"');
    expect((html.match(/h\d+v1h-\d+z/g) ?? []).length).toBeGreaterThan(50);
  });
});

describe("QQScanConnect", () => {
  const render = (enabled: boolean) =>
    renderToStaticMarkup(
      createElement(QQScanConnect, { sessionId: "session-1", enabled, onBound: () => {} }),
    );

  it("offers the scan as a control alone, with its explanation disclosed elsewhere", () => {
    const html = render(false);
    expect(html).toContain(S.qq.scanStart);
    // What scanning is and what it spares the user is semantics, so it is disclosed in the
    // setup fold. A neighbouring button is not a title for a standing sentence.
    expect(html).not.toContain(S.qq.scanHint);
    // Nothing is requested until the user asks for it: no task exists on first render.
    expect(html).not.toContain(S.qq.scanWaiting);
  });

  it("gates the scan while the connection is enabled, and says why", () => {
    const html = render(true);
    expect(html).toContain("disabled=");
    // A rebind would swap the credentials under a live connector, so it is refused with a
    // reason rather than silently doing it.
    // The reason is the button's tooltip and, for screen readers, its description; the button
    // stays focusable so the tooltip can open (a disabled button fires no hover).
    expect(html).toContain('aria-disabled="true"');
    const described = /aria-describedby="([^"]+)"/.exec(html)?.[1];
    expect(described).toBeDefined();
    expect(html).toContain(`id="${described}" class="sr-only">${S.qq.scanDisableFirst}<`);
    expect(render(false)).not.toContain(S.qq.scanDisableFirst);
  });
});

describe("qqScanStep", () => {
  const fresh: QQScanTally = { failures: 0, refreshes: 0 };
  const ok = (res: QQScanPollResponse) => ({ ok: true, res }) as const;
  const failed = (error: unknown) => ({ ok: false, error }) as const;

  it("keeps waiting while the scan has not happened yet", () => {
    expect(qqScanStep(ok({ status: "pending" }), fresh)).toEqual({ kind: "wait" });
    expect(qqScanStep(ok({ status: "none" }), fresh)).toEqual({ kind: "wait" });
  });

  it("hands the binding on, so the editor adopts it without a second GET", () => {
    const binding = { channel: "qq", appId: "102000042" } as QQBindingInfo;
    expect(qqScanStep(ok({ status: "completed", appId: "102000042", binding }), fresh)).toEqual({
      kind: "bound",
      appId: "102000042",
      binding,
    });
  });

  it("rides out a transient failure rather than taking the code off the screen", () => {
    // The user is walking to their phone when one poll 502s. Tearing the panel down there
    // means their scan lands on a task the panel already abandoned and binds nothing.
    const error = new ApiError(502, "qq_scan_failed", "bad gateway");
    expect(qqScanStep(failed(error), fresh)).toEqual({ kind: "wait" });
    expect(qqScanStep(failed(error), { failures: 1, refreshes: 0 })).toEqual({ kind: "wait" });
    // Failing over and over is not transient any more.
    // Giving up releases the task: nothing resolved it, so the server would otherwise hold
    // its key until the sweep — the "key at rest" outcome this flow is shaped to avoid.
    const step = qqScanStep(failed(error), { failures: 2, refreshes: 0 });
    // The error stays beside its words, so the toast offers its report.
    expect(step).toEqual({
      kind: "stop",
      notice: S.qq.scanFailed("bad gateway"),
      releaseTask: true,
      error,
    });
    // One answer that came back resets the run — the loop passes failures: 0 again.
    expect(qqScanStep(ok({ status: "pending" }), { failures: 2, refreshes: 0 })).toEqual({
      kind: "wait",
    });
  });

  it("replaces a lapsed code, but a bounded number of times", () => {
    expect(qqScanStep(ok({ status: "expired" }), fresh)).toEqual({ kind: "refresh" });
    expect(qqScanStep(ok({ status: "expired" }), { failures: 0, refreshes: 2 })).toEqual({
      kind: "refresh",
    });
    // A platform that reports tasks it just created as expired — clock skew, throttling, an
    // outage returning one fixed code — would otherwise loop create/poll forever.
    expect(qqScanStep(ok({ status: "expired" }), { failures: 0, refreshes: 3 })).toEqual({
      kind: "stop",
      notice: S.qq.scanExpiredRepeatedly,
      // The platform reported it expired, so the server already consumed the task on that
      // poll: cancelling it would be a request that can only 404.
      releaseTask: false,
    });
  });
});
