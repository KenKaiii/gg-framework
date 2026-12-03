import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listProjectPages, MAX_PAGES, MAX_ROOT_PROBES } from "./pages.js";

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
      stack: { kind: "web" },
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

  // Regression: a plain site served from its `showcase/` folder listed every
  // page as `/showcase/...`, which the server 404s, so the strip was all blank.
  it("re-roots a plain site's pages at the folder its running server serves", async () => {
    await project({
      "showcase/index.html": "",
      "showcase/panel/index.html": "",
      "showcase/lab/zoom.html": "",
      "notes.html": "",
    });
    const asked: string[] = [];
    const served = new Set(["/index.html", "/panel/index.html", "/lab/zoom.html"]);
    const result = await listProjectPages(dir, {
      answers: async (p) => {
        asked.push(p);
        return served.has(p);
      },
    });
    expect(asked.length).toBeLessThanOrEqual(MAX_ROOT_PROBES);
    expect(result.pages.map((p) => [p.route, p.file])).toEqual([
      ["/", "showcase/index.html"],
      ["/lab/zoom.html", "showcase/lab/zoom.html"],
      ["/panel", "showcase/panel/index.html"],
    ]);
  });

  it("keeps a plain site's routes when its server serves the project itself, or nothing answers", async () => {
    await project({ "index.html": "", "site/about.html": "" });
    const atRoot = await listProjectPages(dir, { answers: async (p) => p === "/index.html" });
    expect(atRoot.pages.map((p) => p.route)).toEqual(["/", "/site/about.html"]);
    const down = await listProjectPages(dir, { answers: async () => false });
    expect(down.pages.map((p) => p.route)).toEqual(["/", "/site/about.html"]);
  });

  it("tells a desktop app's shell, a plain site and a web app apart", async () => {
    const stackOf = async () => (await listProjectPages(dir)).stack;
    await project({ "index.html": "", "about.html": "" });
    expect(await stackOf()).toEqual({ kind: "site" });
    await project({ "package.json": { scripts: { dev: "vite" }, devDependencies: { vite: "8" } } });
    expect(await stackOf()).toEqual({ kind: "web" });
    // Bitties: an Electrobun config at the root, no electrobun dependency.
    await project({ "electrobun.config.ts": "" });
    expect(await stackOf()).toEqual({ kind: "desktop", shell: "Electrobun" });
  });

  it("finds a Tauri app two folders down, and counts it as something to preview", async () => {
    await project({ "showcase/tauri/src-tauri/tauri.conf.json": "{}" });
    const result = await listProjectPages(dir);
    expect(result.stack).toEqual({ kind: "desktop", shell: "Tauri" });
    expect(result.hasWebApp).toBe(true);
  });

  it("knows an Electron app by its dependency", async () => {
    await project({ "package.json": { devDependencies: { electron: "40" } } });
    expect((await listProjectPages(dir)).stack).toEqual({ kind: "desktop", shell: "Electron" });
  });

  // Regression: bitties' preview served a copy of src/mainview (just index.html),
  // and design/ui-variations won because every folder has an index.html.
  it("tells folders apart by their other pages, not just an index", async () => {
    await project({
      "design/ui-variations/index.html": "",
      "design/ui-variations/1-dock.html": "",
      "design/ui-variations/2-stickers.html": "",
      "src/mainview/index.html": "",
    });
    const result = await listProjectPages(dir, { answers: async (p) => p === "/index.html" });
    expect(result.pages.map((p) => [p.route, p.file])).toEqual([["/", "src/mainview/index.html"]]);
  });
});

describe("listProjectPages: phone, native and command-line apps", () => {
  const stackOf = async () => (await listProjectPages(dir)).stack;
  const pbx = (sdk: string) => `buildSettings = { SDKROOT = ${sdk}; };`;

  it("spots phone apps", async () => {
    await project({ "package.json": { dependencies: { expo: "52", "react-native": "0.76" } } });
    expect(await stackOf()).toEqual({ kind: "mobile", framework: "Expo" });
    await project({ "package.json": { dependencies: { "react-native": "0.76" } } });
    expect(await stackOf()).toEqual({ kind: "mobile", framework: "React Native" });
  });

  it("spots Flutter, Xcode iOS, Gradle Android and Swift packages for iOS", async () => {
    await project({ "pubspec.yaml": "name: app\nflutter:\n  uses-material-design: true\n" });
    expect(await stackOf()).toEqual({ kind: "mobile", framework: "Flutter" });
    await fs.rm(path.join(dir, "pubspec.yaml"));

    await project({ "ios/App.xcodeproj/project.pbxproj": pbx("iphoneos") });
    expect(await stackOf()).toEqual({ kind: "mobile", framework: "iOS" });
    await fs.rm(path.join(dir, "ios"), { recursive: true });

    await project({ "app/build.gradle.kts": `plugins { id("com.android.application") }` });
    const android = await listProjectPages(dir);
    expect(android.stack).toEqual({ kind: "mobile", framework: "Android" });
    expect(android.hasWebApp).toBe(true);
    await fs.rm(path.join(dir, "app"), { recursive: true });

    await project({ "Package.swift": "platforms: [.iOS(.v17)]" });
    expect(await stackOf()).toEqual({ kind: "mobile", framework: "iOS" });
  });

  it("spots native desktop apps", async () => {
    await project({ "Mac.xcodeproj/project.pbxproj": pbx("macosx") });
    expect(await stackOf()).toEqual({ kind: "native", toolkit: "macOS" });
    await fs.rm(path.join(dir, "Mac.xcodeproj"), { recursive: true });

    await project({
      "Package.swift": 'platforms: [.macOS(.v14)], targets: [.executableTarget(name: "A")]',
      "Sources/A/App.swift": "import SwiftUI\n@main struct A: App {}",
    });
    expect(await stackOf()).toEqual({ kind: "native", toolkit: "SwiftUI" });
    await fs.rm(path.join(dir, "Package.swift"));

    await project({ "CMakeLists.txt": "find_package(Qt6 REQUIRED COMPONENTS Widgets)" });
    expect(await stackOf()).toEqual({ kind: "native", toolkit: "Qt" });
    await fs.rm(path.join(dir, "CMakeLists.txt"));

    await project({ "Cargo.toml": `[dependencies]\neframe = "0.29"\n` });
    expect(await stackOf()).toEqual({ kind: "native", toolkit: "Rust (eframe)" });
    await fs.rm(path.join(dir, "Cargo.toml"));

    await project({ "requirements.txt": "PySide6>=6.7\n" });
    expect(await stackOf()).toEqual({ kind: "native", toolkit: "Python" });
  });

  it("spots command-line apps, but not servers", async () => {
    await project({
      "Cargo.toml": `[package]\nname = "x"\n[dependencies]\nclap = "4"\n`,
      "src/main.rs": "",
    });
    expect(await stackOf()).toEqual({ kind: "cli", language: "Rust" });
    await project({ "Cargo.toml": `[package]\nname = "x"\n[dependencies]\naxum = "0.7"\n` });
    expect(await stackOf()).toEqual({ kind: "web" });
    await fs.rm(path.join(dir, "Cargo.toml"));
    await fs.rm(path.join(dir, "src"), { recursive: true });

    await project({
      "pyproject.toml": `[project]\ndependencies = ["rich"]\n[project.scripts]\nx = "x:main"\n`,
    });
    expect(await stackOf()).toEqual({ kind: "cli", language: "Python" });
    await project({
      "pyproject.toml": `[project]\ndependencies = ["fastapi"]\n[project.scripts]\nx = "x:main"\n`,
    });
    expect(await stackOf()).toEqual({ kind: "web" });
    await fs.rm(path.join(dir, "pyproject.toml"));

    await project({
      "package.json": { bin: { tool: "cli.js" }, scripts: { start: "node cli.js" } },
    });
    expect(await stackOf()).toEqual({ kind: "cli", language: "Node" });
    // A web framework beside a bin is still a web app.
    await project({ "package.json": { bin: "cli.js", dependencies: { vite: "6" } } });
    expect(await stackOf()).toEqual({ kind: "web" });
  });
});
