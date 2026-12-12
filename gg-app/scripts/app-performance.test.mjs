import { expect, it } from "vitest";
import config, { runWebKitAction } from "../../bench.config.mjs";

it("fails a WebKit case only above its background-read budget, even with a complete transcript", async () => {
  const test = config.cases.find((entry) => entry.name === "restore-small");
  const run = (reads) =>
    runWebKitAction(test, {
      async goto() {},
      async waitFor() {},
      eval: () => ({
        calls: { agent_background_sessions: reads },
        inputTimes: [],
        ok: true,
        value: "",
        unknown: [],
      }),
    });
  await expect(run(2)).resolves.toBeUndefined();
  await expect(run(3)).rejects.toThrow("background_reads <= 2, got 3");
});
