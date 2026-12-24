/**
 * The page a browser gets while the server is still starting (packages/server/src/hmr/
 * starting-page.ts writes its words). It hangs from above, not centred: what comes to stand below
 * moves nothing over it.
 */
import { Spinner, Text } from "@prismshadow/penguin-kit";
import { NoticeTitle } from "./notice";

export function ServerStarting({ logo }: { logo: string }) {
  return (
    <main role="status" className="flex flex-col items-center px-8 pt-40 text-center">
      <img alt="" src={logo} className="mb-4 size-14" />
      <NoticeTitle id="heading">{"{{heading}}"}</NoticeTitle>
      <Text variant="muted" id="wait" className="min-h-lh mt-1 max-w-md text-balance">
        {"{{wait}}"}
      </Text>
      <div id="turning" className="mt-5 text-muted-foreground">
        <Spinner aria-hidden role={undefined} aria-label={undefined} />
      </div>
      <Text variant="muted" id="time" aria-live="off" className="min-h-lh mt-3 tabular-nums" />
      <Text variant="muted" id="slow" className="min-h-lh max-w-md text-balance" />
    </main>
  );
}
