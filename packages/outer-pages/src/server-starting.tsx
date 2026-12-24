/**
 * The page a browser gets while the server is still starting (packages/server/src/hmr/
 * starting-page.ts writes its words). It hangs from above, not centred: what comes to stand below
 * moves nothing over it.
 */
import { Spinner } from "@prismshadow/penguin-kit";
import { NoticeText, NoticeTitle } from "./notice";

export function ServerStarting({ logo }: { logo: string }) {
  return (
    <main role="status" className="flex flex-col items-center px-8 pt-[30vh] text-center">
      <img alt="" src={logo} className="mb-4 size-14" />
      <NoticeTitle id="heading">{"{{heading}}"}</NoticeTitle>
      <NoticeText id="wait" className="mt-1 max-w-md text-balance">
        {"{{wait}}"}
      </NoticeText>
      <div id="turning" className="mt-5 text-muted-foreground">
        <Spinner aria-hidden role={undefined} aria-label={undefined} />
      </div>
      <NoticeText id="time" aria-live="off" className="mt-3 tabular-nums" />
      <NoticeText id="slow" className="max-w-md text-balance" />
    </main>
  );
}
