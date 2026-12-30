/**
 * The page a browser gets while the server is still starting: packages/server/src/hmr/starting.ts
 * writes its words and has it reload itself.
 */
import { Spinner, Text } from "@prismshadow/penguin-kit";
import { NoticeTitle } from "./notice";

export function ServerStarting({ logo }: { logo: string }) {
  return (
    <main role="status" className="flex flex-col items-center px-8 pt-40 text-center">
      <img alt="" src={logo} className="mb-4 size-14" />
      <NoticeTitle>{"{{heading}}"}</NoticeTitle>
      <Text variant="muted" className="mt-1 max-w-md text-balance">
        {"{{wait}}"}
      </Text>
      <div className="mt-5 text-muted-foreground">
        <Spinner aria-hidden role={undefined} aria-label={undefined} />
      </div>
    </main>
  );
}
