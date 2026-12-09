import { SearchInput } from "@prismshadow/penguin-kit"

export default function SearchInputDisabled() {
  return <SearchInput className="max-w-xs" placeholder="Search files…" defaultValue="tokens.css" disabled />
}
