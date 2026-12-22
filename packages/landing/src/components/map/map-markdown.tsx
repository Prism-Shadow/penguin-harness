/** A place's longer text, a chunk of its own: only the panel needs the Markdown renderer. */
import Markdown from "react-markdown";
import { useNavigate } from "react-router";

export default function MapMarkdown({ text }: { text: string }) {
  const navigate = useNavigate();
  return (
    <Markdown
      components={{
        a: ({ href = "", children }) => {
          const onMap = href.startsWith("/map/") && !href.startsWith("/map/code/");
          return (
            <a
              href={href}
              onClick={(event) => {
                if (!onMap || event.metaKey || event.ctrlKey || event.shiftKey) return;
                event.preventDefault();
                void navigate(href);
              }}
              {...(href.startsWith("/") ? {} : { target: "_blank", rel: "noreferrer" })}
            >
              {children}
            </a>
          );
        },
      }}
    >
      {text}
    </Markdown>
  );
}
