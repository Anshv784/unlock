import { useEffect, useMemo, useRef, useState } from "react";
import { marked, search, type Entry, type Hit } from "./engine";

const ASKED: [string, string][] = [
  ["What happens if the share price climbs?", "/docs/numbers#collateral-and-liquidation"],
  ["How much do I make?", "/docs/numbers#what-you-make"],
  ["Can I close before unlock day?", "/docs/how-it-works#closing-early"],
  ["What can the issuer do to my tokens?", "/docs/risks#what-the-issuer-can-do"],
  ["How do I run a real lock without real money?", "/docs/run#real-transactions-on-a-copy-of-mainnet"],
];

const Marks = ({ text, terms, room }: { text: string; terms: string[]; room?: number }) => <>{marked(text, terms, room).map((p, i) => (p.hit ? <mark key={i}>{p.s}</mark> : p.s))}</>;

export function Search({ entries, onClose, go }: { entries: Entry[]; onClose: () => void; go: (href: string) => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const [on, setOn] = useState(0);
  const hits = useMemo<Hit[]>(() => search(entries, q), [entries, q]);
  const links = q.trim() ? hits.map((h) => h.href) : ASKED.map((a) => a[1]);

  useEffect(() => {
    if (!box.current?.open) box.current?.showModal();
  }, []);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [on, q]);

  const pick = (href?: string) => {
    if (!href) return;
    box.current?.close();
    go(href);
  };
  const row = (i: number, href: string, children: React.ReactNode) => (
    <a key={href} id={`hit-${i}`} role="option" aria-selected={i === on} href={href} tabIndex={-1} onMouseMove={() => on !== i && setOn(i)} onClick={(e) => e.metaKey || e.ctrlKey || (e.preventDefault(), pick(href))}>
      {children}
    </a>
  );

  return (
    <dialog className="find" ref={box} onClose={onClose} onClick={(e) => e.target === box.current && box.current?.close()} aria-label="Search the docs">
      <div
        className="find-in"
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (links.length) setOn((on + (e.key === "ArrowDown" ? 1 : -1) + links.length) % links.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(links[on]);
          }
        }}
      >
        <div className="find-top">
          <Lens />
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOn(0);
            }}
            placeholder="Search the docs"
            role="combobox"
            aria-expanded={links.length > 0}
            aria-controls="hits"
            aria-activedescendant={links.length ? `hit-${on}` : undefined}
            aria-label="Search the docs"
            spellCheck={false}
            autoComplete="off"
            enterKeyHint="go"
          />
          <button onClick={() => box.current?.close()}>Close</button>
        </div>
        <div className="find-list" id="hits" role="listbox" aria-label={q.trim() ? "Results" : "Common questions"} ref={list}>
          {!q.trim() && (
            <>
              <p>Common questions</p>
              {ASKED.map(([t, h], i) => row(i, h, <b>{t}</b>))}
            </>
          )}
          {q.trim() &&
            hits.map((h, i) =>
              row(
                i,
                h.href,
                <>
                  <span>{h.heading === h.page ? "Page" : h.page}</span>
                  <b>
                    <Marks text={h.heading} terms={h.terms} />
                  </b>
                  {h.line && (
                    <small>
                      <Marks text={h.line} terms={h.terms} />
                    </small>
                  )}
                </>,
              ),
            )}
          {q.trim() && !hits.length && (
            <p className="find-none">
              Nothing for "{q.trim()}". Try one word, like <button onClick={() => setQ("funding")}>funding</button>, <button onClick={() => setQ("liquidation")}>liquidation</button> or <button onClick={() => setQ("fork")}>fork</button>.
            </p>
          )}
        </div>
        <div className="find-keys" aria-hidden>
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> move
          </span>
          <span>
            <kbd>↵</kbd> open
          </span>
          <span>
            <kbd>esc</kbd> close
          </span>
        </div>
      </div>
      <p className="sr" role="status">
        {q.trim() ? `${hits.length} results` : ""}
      </p>
    </dialog>
  );
}

export const Lens = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
    <circle cx="7.8" cy="7.8" r="5.3" />
    <path d="M11.8 11.8L16 16" />
  </svg>
);
