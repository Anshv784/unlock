import { useEffect, useState } from "react";
// Tiny history router: "/" landing, "/app/*" product, "/docs/*" docs.
export function navigate(to: string) {
  if (to === location.pathname + location.hash) return;
  history.pushState(null, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo({ top: 0 });
}
export function useRoute() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const f = () => setPath(location.pathname);
    window.addEventListener("popstate", f);
    return () => window.removeEventListener("popstate", f);
  }, []);
  return path;
}
export function link(e: React.MouseEvent, to: string) {
  if (e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  navigate(to);
}
