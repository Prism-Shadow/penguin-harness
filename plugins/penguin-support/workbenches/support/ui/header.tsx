import {
  Button,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
} from "@prismshadow/penguin-kit";
import { useTitleRow, type Row } from "./title-row.js";

/** The page's own header, for where the app has no top row to put it on. */
export function Header({ row }: { row: Row }) {
  useTitleRow(row);
  return (
    <PageHeader className="in-data-title-row:hidden">
      <PageHeaderContent>
        {row.back && (
          <Button variant="link" size="sm" onClick={row.back.press}>
            {row.back.label}
          </Button>
        )}
        <PageHeaderTitle>{row.title}</PageHeaderTitle>
      </PageHeaderContent>
      <PageHeaderActions>
        {row.buttons.map(({ id, label, disabled, primary, press }) => (
          <Button
            key={id}
            variant={primary ? "default" : "outline"}
            disabled={disabled}
            onClick={press}
          >
            {label}
          </Button>
        ))}
      </PageHeaderActions>
    </PageHeader>
  );
}
