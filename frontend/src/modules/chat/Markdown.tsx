import { Children, isValidElement, memo, useState, type ReactElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy } from "lucide-react";
import { copyText } from "@/utils/clipboard";

function CodeBlock({ language, code }: { language?: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="my-3 overflow-hidden rounded-lg border border-line bg-[var(--bg-gray-50,#f8f9fb)]">
      <div className="flex h-9 items-center justify-between border-b border-line px-3 text-xs text-muted">
        <span className="font-mono">{language || "code"}</span>
        <button
          type="button"
          onClick={async () => {
            if (await copyText(code)) {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            }
          }}
          className="flex h-7 items-center gap-1.5 rounded px-1.5 hover:bg-hover hover:text-ink"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="scroll-thin overflow-x-auto p-3.5 text-[13px] leading-relaxed">
        <code className="font-mono">{code}</code>
      </pre>
    </div>
  );
}

const components: Components = {
  pre({ children }) {
    const child = Children.toArray(children).find(isValidElement) as
      | ReactElement<{ className?: string; children?: ReactNode }>
      | undefined;
    const lang = /language-([\w+#.-]+)/.exec(child?.props.className ?? "")?.[1];
    const code = String(child?.props.children ?? "").replace(/\n$/, "");
    return <CodeBlock language={lang} code={code} />;
  },
  code({ children }) {
    return <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.86em]">{children}</code>;
  },
  a({ href, children }) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-accent underline underline-offset-2">
        {children}
      </a>
    );
  },
  table({ children }) {
    return (
      <div className="scroll-thin my-3 overflow-x-auto">
        <table>{children}</table>
      </div>
    );
  },
};

/** Safe markdown: raw HTML is not rendered and unsafe URLs are stripped by react-markdown. */
export const Markdown = memo(function Markdown({ content }: { content: string }) {
  return (
    <div className="md text-ink">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  );
});
