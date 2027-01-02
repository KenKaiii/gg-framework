// A background command's tool, as a file name FileIcon knows: the Git pane's icon set.
const TOOL_FILES: ReadonlyMap<string, string> = new Map([
  ["npm", ".npmrc"],
  ["npx", ".npmrc"],
  ["pnpm", "pnpm-lock.yaml"],
  ["pnpx", "pnpm-lock.yaml"],
  ["yarn", "yarn.lock"],
  ["bun", "bun.lock"],
  ["bunx", "bun.lock"],
  ["node", "package.json"],
  ["nodemon", "package.json"],
  ["deno", "deno.json"],
  ["tsx", "x.ts"],
  ["ts-node", "x.ts"],
  ["tsc", "tsconfig.json"],
  ["vite", "vite.config.ts"],
  ["vitest", "vitest.config.ts"],
  ["jest", "jest.config.js"],
  ["next", "next.config.js"],
  ["nuxt", "nuxt.config.ts"],
  ["astro", "astro.config.mjs"],
  ["webpack", "webpack.config.js"],
  ["turbo", "turbo.json"],
  ["nx", "nx.json"],
  ["eslint", ".eslintrc"],
  ["tailwindcss", "tailwind.config.js"],
  ["python", "x.py"],
  ["python3", "x.py"],
  ["pip", "x.py"],
  ["pip3", "x.py"],
  ["uv", "x.py"],
  ["uvicorn", "x.py"],
  ["gunicorn", "x.py"],
  ["flask", "x.py"],
  ["pytest", "x.py"],
  ["poetry", "x.py"],
  ["cargo", "x.rs"],
  ["rustc", "x.rs"],
  ["go", "x.go"],
  ["ruby", "x.rb"],
  ["rails", "x.rb"],
  ["bundle", "x.rb"],
  ["rake", "x.rb"],
  ["php", "x.php"],
  ["composer", "x.php"],
  ["java", "x.java"],
  ["mvn", "pom.xml"],
  ["swift", "x.swift"],
  ["dart", "x.dart"],
  ["flutter", "x.dart"],
  ["elixir", "x.ex"],
  ["mix", "x.ex"],
  ["docker", "Dockerfile"],
  ["docker-compose", "Dockerfile"],
  ["terraform", "x.tf"],
  ["sh", "x.sh"],
  ["bash", "x.sh"],
  ["zsh", "x.sh"],
]);
// Words in front of the program, and steps that only set the scene for it.
const PREFIXES = new Set(["sudo", "env", "exec", "time", "nohup", "command"]);
const SETUP = new Set(["cd", "export", "source", ".", "set", "pushd", "sleep"]);
const SCRIPT = /\.(sh|bash|zsh|py|js|mjs|cjs|ts|rb|php|pl|lua|ps1|bat)$/;

/** A file name whose type icon stands for the tool `command` runs, or null when a plain terminal icon fits. */
export function taskIconFile(command: string): string | null {
  for (const step of command.split(/&&|\|\||[;|\n]/)) {
    const words = step.trim().split(/\s+/).filter(Boolean);
    while (words[0] && (/^[A-Za-z_]\w*=/.test(words[0]) || PREFIXES.has(words[0]))) words.shift();
    const program = words[0];
    if (!program || SETUP.has(program)) continue;
    const base = (program.split(/[\\/]/).pop() ?? program).toLowerCase();
    // A script run by its path: its own type says what it is.
    return TOOL_FILES.get(base) ?? (SCRIPT.test(base) ? base : null);
  }
  return null;
}
