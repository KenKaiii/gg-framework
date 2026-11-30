import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listProjectPages, MAX_PAGES } from "./pages.js";

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "gg-pages-"));
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

async function project(files: Record<string, string | object>): Promise<void> {
  for (const [rel, body] of Object.entries(files)) {
    const file = path.join(dir, rel);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, typeof body === "string" ? body : JSON.stringify(body));
  }
}

const routes = async () => (await listProjectPages(dir)).pages.map((p) => p.route);

describe("listProjectPages", () => {
  it("reads Next's app router, dropping route groups, private folders and dynamic routes", async () => {
    await project({
      "package.json": { scripts: { dev: "next dev" }, dependencies: { next: "15" } },
      "pnpm-lock.yaml": "",
      "src/app/page.tsx": "",
      "src/app/layout.tsx": "",
      "src/app/(shop)/cart/page.tsx": "",
      "src/app/checkout/payment/page.tsx": "",
      "src/app/shop/[slug]/page.tsx": "",
      "src/app/_parts/page.tsx": "",
      "src/app/@modal/login/page.tsx": "",
    });
    const result = await listProjectPages(dir);
    expect(result.pages).toEqual([
      { route: "/", name: "Home", group: "", file: "src/app/page.tsx" },
      { route: "/cart", name: "Cart", group: "Shop", file: "src/app/(shop)/cart/page.tsx" },
      {
        route: "/checkout/payment",
        name: "Payment",
        group: "Checkout",
        file: "src/app/checkout/payment/page.tsx",
      },
    ]);
    expect(result).toMatchObject({ hasWebApp: true, devCommand: "pnpm dev", appDir: "" });
  });

  it("reads Next's pages router without api routes or _app", async () => {
    await project({
      "package.json": { scripts: { dev: "next dev" }, dependencies: { next: "14" } },
      "pages/index.tsx": "",
      "pages/_app.tsx": "",
      "pages/api/hello.ts": "",
      "pages/sign-in.tsx": "",
      "pages/blog/index.tsx": "",
      "pages/blog/[id].tsx": "",
    });
    const { pages, devCommand } = await listProjectPages(dir);
    expect(pages.map((p) => [p.route, p.name])).toEqual([
      ["/", "Home"],
      ["/blog", "Blog"],
      ["/sign-in", "Sign in"],
    ]);
    expect(devCommand).toBe("npm run dev");
  });

  it("reads SvelteKit, Astro and Nuxt routes", async () => {
    await project({
      "package.json": { devDependencies: { "@sveltejs/kit": "2" } },
      "src/routes/+page.svelte": "",
      "src/routes/(app)/settings/+page.svelte": "",
      "src/routes/posts/[slug]/+page.svelte": "",
      "src/routes/about/+page.ts": "",
    });
    expect(await routes()).toEqual(["/", "/settings"]);

    await fs.rm(dir, { recursive: true, force: true });
    await project({
      "package.json": { dependencies: { astro: "5" } },
      "src/pages/index.astro": "",
      "src/pages/about.md": "",
      "src/pages/rss.xml.ts": "",
      "src/pages/_draft.astro": "",
    });
    expect(await routes()).toEqual(["/", "/about"]);

    await fs.rm(dir, { recursive: true, force: true });
    await project({
      "package.json": { dependencies: { nuxt: "3" } },
      "pages/index.vue": "",
      "pages/users/index.vue": "",
      "pages/users/[id].vue": "",
    });
    expect(await routes()).toEqual(["/", "/users"]);
  });

  it("reads Remix flat routes", async () => {
    await project({
      "package.json": { dependencies: { "@remix-run/react": "2" } },
      "app/routes/_index.tsx": "",
      "app/routes/about.tsx": "",
      "app/routes/blog._index.tsx": "",
      "app/routes/blog.$slug.tsx": "",
      "app/routes/_auth.login.tsx": "",
      "app/routes/settings/route.tsx": "",
      "app/routes/data.server.ts": "",
    });
    const { pages } = await listProjectPages(dir);
    expect(pages.map((p) => [p.route, p.group])).toEqual([
      ["/", ""],
      ["/about", "About"],
      ["/blog", "Blog"],
      ["/login", "Auth"],
      ["/settings", "Settings"],
    ]);
  });

  it("lists plain html files, and finds a web app inside a monorepo", async () => {
    await project({
      "index.html": "",
      "about/index.html": "",
      "contact.html": "",
      "node_modules/x/index.html": "",
      "tests/fixture.html": "",
      "mockups/idea.html": "",
    });
    expect(await routes()).toEqual(["/", "/about", "/contact.html"]);

    await fs.rm(dir, { recursive: true, force: true });
    await project({
      "package.json": { name: "root", private: true },
      "packages/cli/package.json": { name: "cli" },
      "apps/web/package.json": { scripts: { dev: "vite" }, devDependencies: { vite: "7" } },
      "apps/web/index.html": "",
      "pnpm-lock.yaml": "",
    });
    expect(await listProjectPages(dir)).toEqual({
      pages: [{ route: "/", name: "Home", group: "", file: "apps/web/index.html" }],
      hasWebApp: true,
      devCommand: "pnpm dev",
      appDir: "apps/web",
    });
  });

  it("lists only a bundler app's entry page, never its harness or tool pages", async () => {
    await project({
      "package.json": { scripts: { dev: "vite" }, devDependencies: { vite: "7" } },
      "index.html": "",
      "dev/broken-harness.html": "",
      "live-preview/frame.html": "",
      "mockups/single-window/preview.html": "",
    });
    expect(await routes()).toEqual(["/"]);
  });

  it("reads a react-router app's routes from its code, each mapped to its page file", async () => {
    await project({
      "package.json": { scripts: { dev: "vite" }, dependencies: { "react-router-dom": "7" } },
      "index.html": "",
      "src/App.tsx": `import { Routes, Route } from "react-router-dom";
import { lazy } from "react";
import Home from "./pages/Home";
import { Settings } from "@/screens/Settings";
const Privacy = lazy(() => import("@/pages/legal/Privacy"));
const Billing = routePage("billing");
export const App = () => (
  <Routes>
    <Route path="/" element={<Home />} />
    <Route
      element={<Privacy />}
      path="/privacy"
    />
    <Route path="/settings" element={<Settings />} />
    <Route path="/billing" element={<Billing />} />
    <Route path="/course/:id" element={<Home />} />
    <Route path="nested" element={<Home />} />
    <Route path="*" element={<Home />} />
  </Routes>
);`,
      "src/pages/Home.tsx": "",
      "src/pages/legal/Privacy.tsx": "",
      "src/pages/Billing.tsx": "",
      "src/screens/Settings.tsx": "",
      "src/pages/__tests__/App.test.tsx": `import { Route } from "react-router-dom"; <Route path="/from-a-test" />`,
    });
    expect((await listProjectPages(dir)).pages.map((p) => [p.route, p.file])).toEqual([
      ["/", "src/pages/Home.tsx"],
      ["/billing", "src/pages/Billing.tsx"],
      ["/privacy", "src/pages/legal/Privacy.tsx"],
      ["/settings", "src/screens/Settings.tsx"],
    ]);
  });

  it("reads route objects and TanStack file routes", async () => {
    await project({
      "package.json": { devDependencies: { vite: "7" } },
      "index.html": "",
      "src/router.tsx": `import { createBrowserRouter } from "react-router-dom";
import Shop from "./views/Shop";
export const router = createBrowserRouter([
  { path: "/", element: <Shop /> },
  { path: "/about", element: <About /> },
  { path: "/users/:id", element: <Shop /> },
]);`,
      "src/views/Shop.tsx": "",
      "src/routes/pricing.tsx": `export const Route = createFileRoute("/pricing")({ component: Pricing });`,
      "src/routes/posts.$id.tsx": `export const Route = createFileRoute("/posts/$id")({});`,
    });
    expect((await listProjectPages(dir)).pages.map((p) => [p.route, p.file])).toEqual([
      ["/", "src/views/Shop.tsx"],
      ["/about", "src/router.tsx"],
      ["/pricing", "src/routes/pricing.tsx"],
    ]);
  });

  it("caps the list and says when there's no web app", async () => {
    const many: Record<string, string | object> = {
      "package.json": { dependencies: { next: "15" } },
    };
    for (let i = 0; i < MAX_PAGES + 10; i++)
      many[`app/p${String(i).padStart(2, "0")}/page.tsx`] = "";
    await project(many);
    expect(await routes()).toHaveLength(MAX_PAGES);

    await fs.rm(dir, { recursive: true, force: true });
    await project({ "package.json": { scripts: { build: "tsc" } }, "src/index.ts": "" });
    expect(await listProjectPages(dir)).toMatchObject({
      pages: [],
      hasWebApp: false,
      devCommand: null,
    });
  });
});
