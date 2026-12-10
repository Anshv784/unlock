import { Buffer } from "buffer";
(globalThis as any).Buffer ??= Buffer;
import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { useRoute } from "./lib/router";

const Landing = lazy(() => import("./landing/Landing"));
const Product = lazy(() => import("./product/Product"));

function Root() {
  const path = useRoute();
  return <Suspense fallback={<div className="boot" />}>{path.startsWith("/app") ? <Product path={path} /> : <Landing />}</Suspense>;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
