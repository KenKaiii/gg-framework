// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CritterParade, paradeOf } from "./CritterParade";

afterEach(cleanup);

describe("CritterParade", () => {
  it("walks its critters on a fixed strip of ground", () => {
    const { container } = render(<CritterParade walkers={paradeOf(["fox"])} />);
    const row = container.querySelector(".ground")?.textContent?.split("\n")[0] ?? "";
    expect(row).toHaveLength(88);
    expect(container.querySelectorAll(".walker")).toHaveLength(1);
  });
});
