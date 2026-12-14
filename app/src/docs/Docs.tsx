// The site's copy of /docs in the repo. One set of Markdown files, readable on GitHub and here.
import { Marked } from "marked";
import { useEffect, useMemo, useRef, useState } from "react";
import { link, navigate } from "../lib/router";
import { Wordmark } from "../ui/Logo";
import { Lens, Search } from "./Search";
import { index } from "./engine";
import "./docs.css";

const files = import.meta.glob("../../../docs/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const images = import.meta.glob(["../../../docs/app.png", "../../../docs/img/*.svg"], { query: "?url", import: "default", eager: true }) as Record<string, string>;
const ORDER = [
  ["Use it", ["README", "how-it-works", "numbers", "risks"]],
  ["Build on it", ["program", "data", "run"]],
] as const;

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/<[^>]+>|[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
const title = (f: string) => files[`../../../docs/${f}.md`].match(/^# (.+)$/m)![1];
const href = (f: string) => (f === "README" ? "/docs" : `/docs/${f}`);
const PAGES = ORDER.flatMap(([, fs]) => fs.map((f) => ({ f, title: title(f), href: href(f) })));

const ENTRIES = index(PAGES.map((p) => ({ ...p, src: files[`../../../docs/${p.f}.md`] })), slugify);
const MAC = /Mac|iPhone|iPad/.test(navigator.platform);

/** Scroll to a heading and light it up for a moment, so a search lands somewhere you can see. */
function land(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView();
  el.animate([{ color: "#ff8a60" }, { color: "#ff8a60", offset: 0.4 }, { color: "#fdf5ea" }], { duration: 1800, easing: "ease-out" });
}

function render(src: string) {
  const toc: { id: string; text: string }[] = [];
  const md = new Marked({
    renderer: {
      heading({ tokens, depth, text }) {
        const html = this.parser.parseInline(tokens), words = text.replace(/`/g, ""), id = slugify(words);
        if (depth === 2) toc.push({ id, text: words });
        return depth === 1 ? `<h1>${html}</h1>` : `<h${depth} id="${id}"><a href="#${id}">${html}</a></h${depth}>`;
      },
      link({ href: h, tokens }) {
        const html = this.parser.parseInline(tokens), own = h.match(/^([\w-]+)\.md(#.*)?$/);
        return own ? `<a href="${href(own[1])}${own[2] ?? ""}">${html}</a>` : `<a href="${h}"${h.startsWith("http") ? ' target="_blank" rel="noreferrer"' : ""}>${html}</a>`;
      },
      image({ href: h, text }) {
        return `<img src="${images[`../../../docs/${h}`] ?? h}" alt="${text}" />`;
      },
      code({ text, lang }) {
        const safe = text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
        return `<div class="code"><pre><code>${safe}</code></pre>${lang ? "<button data-copy>Copy</button>" : ""}</div>`;
      },
    },
  });
  const html = (md.parse(src) as string).replace(/<table>/g, '<div class="wide" tabindex="0"><table>').replace(/<\/table>/g, "</table></div>");
  return { html, toc };
}

export default function Docs({ path }: { path: string }) {
  const slug = path.replace(/^\/docs\/?/, "").replace(/\/$/, "");
  const at = PAGES.findIndex((p) => p.href === (slug ? `/docs/${slug}` : "/docs"));
  const page = PAGES[at];
  const { html, toc } = useMemo(() => (page ? render(files[`../../../docs/${page.f}.md`]) : { html: "<h1>Page not found</h1><p>Pick one from the list.</p>", toc: [] }), [page]);
  const body = useRef<HTMLElement>(null);
  const [here, setHere] = useState("");
  const [finding, setFinding] = useState(false);

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName);
      if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing)) {
        e.preventDefault();
        setFinding(true);
      }
    };
    addEventListener("keydown", f);
    return () => removeEventListener("keydown", f);
  }, []);
  const go = (to: string) => {
    const [p, id] = to.split("#");
    const same = p === location.pathname;
    navigate(to);
    if (same) id ? land(id) : scrollTo(0, 0); // another page lands itself once it has rendered
  };

  useEffect(() => {
    document.title = `${page?.f === "README" ? "Docs" : page?.title ?? "Not found"} | Unlock`;
    location.hash ? land(location.hash.slice(1)) : scrollTo(0, 0);
    return () => {
      document.title = "Unlock: lock the pre-IPO gap";
    };
  }, [page]);

  useEffect(() => {
    const heads = [...(body.current?.querySelectorAll("h2[id]") ?? [])] as HTMLElement[];
    const f = () => setHere([...heads].reverse().find((h) => h.getBoundingClientRect().top < 140)?.id ?? "");
    f();
    addEventListener("scroll", f, { passive: true });
    return () => removeEventListener("scroll", f);
  }, [html]);

  const onClick = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    const copy = t.closest("[data-copy]");
    if (copy) {
      navigator.clipboard.writeText(copy.parentElement!.querySelector("code")!.textContent ?? "").then(
        () => {
          copy.textContent = "Copied";
          setTimeout(() => (copy.textContent = "Copy"), 1500);
        },
        () => (copy.textContent = "Select and copy"),
      );
      return;
    }
    const a = t.closest("a"), h = a?.getAttribute("href");
    if (h?.startsWith("/") && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      go(h);
    }
  };

  const list = (
    <>
      {ORDER.map(([name, fs]) => (
        <div key={name}>
          <b>{name}</b>
          {fs.map((f) => (
            <a key={f} href={href(f)} onClick={(e) => link(e, href(f))} aria-current={page?.f === f ? "page" : undefined}>
              {title(f)}
            </a>
          ))}
        </div>
      ))}
    </>
  );

  return (
    <div className="docs">
      <header className="docs-top">
        <a href="/" onClick={(e) => link(e, "/")} aria-label="Unlock home">
          <Wordmark />
        </a>
        <span>Docs</span>
        <button className="docs-find" onClick={() => setFinding(true)} aria-keyshortcuts="Meta+K Control+K /">
          <Lens />
          <span>Search the docs</span>
          <kbd>{MAC ? "⌘K" : "Ctrl K"}</kbd>
        </button>
        <a className="docs-open" href="/app" onClick={(e) => link(e, "/app")}>
          Open app
        </a>
      </header>
      <div className="docs-in">
        <nav className="docs-nav" aria-label="Docs">
          {list}
        </nav>
        <details className="docs-menu" key={path}>
          <summary>{page?.title ?? "All pages"}</summary>
          <nav aria-label="Docs">{list}</nav>
        </details>
        <main>
          <article ref={body} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
          {page && (
            <div className="docs-next">
              {PAGES[at - 1] ? (
                <a href={PAGES[at - 1].href} onClick={(e) => link(e, PAGES[at - 1].href)}>
                  <small>Previous</small>
                  {PAGES[at - 1].title}
                </a>
              ) : (
                <span />
              )}
              {PAGES[at + 1] && (
                <a href={PAGES[at + 1].href} onClick={(e) => link(e, PAGES[at + 1].href)}>
                  <small>Next</small>
                  {PAGES[at + 1].title}
                </a>
              )}
            </div>
          )}
        </main>
        {toc.length > 1 && (
          <nav className="docs-toc" aria-label="On this page">
            <b>On this page</b>
            {toc.map((t) => (
              <a key={t.id} href={`#${t.id}`} aria-current={here === t.id || undefined}>
                {t.text}
              </a>
            ))}
          </nav>
        )}
      </div>
      {finding && <Search entries={ENTRIES} onClose={() => setFinding(false)} go={go} />}
    </div>
  );
}
