// @vitest-environment jsdom
import { holdModalExit } from "./modal-exit.test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { PhoneStatus } from "@kenkaiiii/gg-protocol";

const phone = vi.hoisted(() => ({
  state: { relay: null, online: false, phones: [], pairing: null } as PhoneStatus,
}));

vi.mock("./agent", () => ({
  waitForReady: () => Promise.resolve(),
  openUrl: vi.fn(),
  getPhoneStatus: vi.fn(() => Promise.resolve(structuredClone(phone.state))),
  setPhoneRelay: vi.fn((url: string) => {
    phone.state = { ...phone.state, relay: url };
    return Promise.resolve(structuredClone(phone.state));
  }),
  startPhonePairing: vi.fn(() => {
    phone.state = {
      ...phone.state,
      online: true,
      pairing: { url: "ggcoder://pair?d=eyJ2IjoxfQ", expiresAt: Date.now() + 300_000 },
    };
    return Promise.resolve(structuredClone(phone.state));
  }),
  cancelPhonePairing: vi.fn(() => {
    phone.state = { ...phone.state, pairing: null };
    return Promise.resolve(structuredClone(phone.state));
  }),
  unpairPhone: vi.fn((id: string) => {
    phone.state = { ...phone.state, phones: phone.state.phones.filter((p) => p.id !== id) };
    return Promise.resolve(structuredClone(phone.state));
  }),
}));

const toasts = vi.hoisted(() => [] as string[]);
vi.mock("./toast", () => ({ toast: (m: string) => toasts.push(m) }));

import { cancelPhonePairing, openUrl, startPhonePairing, unpairPhone } from "./agent";
import { RemotePage } from "./RemotePage";

const settle = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });

beforeEach(() => {
  phone.state = { relay: null, online: false, phones: [], pairing: null };
  toasts.length = 0;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("RemotePage › Phone", () => {
  it("shows a code straight away, with no relay to fill in", async () => {
    render(<RemotePage />);
    await settle();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: "Show code" }).hasAttribute("disabled")).toBe(false);
  });

  it("shows a scannable code in a dialog with a countdown, then cancels it", async () => {
    phone.state = { ...phone.state, relay: "wss://relay.example.com" };
    render(<RemotePage />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Show code" }));
    await settle();
    expect(startPhonePairing).toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", { name: "Pair a phone" });
    const qr = within(dialog).getByRole("img", { name: /Pairing code/ });
    expect(qr.querySelector("path")?.getAttribute("d")).toMatch(/^M\d+ \d+h1v1h-1z/);
    expect(screen.getByText(/Expires in [45]:\d\d/)).toBeTruthy();
    expect(screen.getByText("Online")).toBeTruthy();
    const { animations, finish } = holdModalExit(dialog);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await settle();
    expect(cancelPhonePairing).toHaveBeenCalledOnce();
    expect(animations).toHaveBeenCalledOnce();
    expect(dialog.inert).toBe(true);
    expect(qr.isConnected).toBe(true);
    await act(async () => finish());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("announces a newly paired phone and lists it with Unpair", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    phone.state = { ...phone.state, relay: "wss://relay.example.com" };
    render(<RemotePage />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Show code" }));
    await settle();
    const dialog = screen.getByRole("dialog", { name: "Pair a phone" });
    const { finish } = holdModalExit(dialog);
    phone.state = {
      ...phone.state,
      pairing: null,
      phones: [
        {
          id: "p1",
          name: "Ken's iPhone",
          platform: "ios",
          pairedAt: 1,
          lastSeenAt: Date.now(),
          connected: true,
        },
      ],
    };
    await act(async () => {
      vi.advanceTimersByTime(1600);
    });
    await settle();
    expect(toasts).toContain("Ken's iPhone paired.");
    // The new phone is already listed while the used code fades out.
    expect(screen.getByText("Connected")).toBeTruthy();
    expect(dialog.inert).toBe(true);
    await act(async () => finish());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Connected")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Unpair Ken's iPhone" }));
    await settle();
    expect(unpairPhone).toHaveBeenCalledWith("p1");
    expect(screen.queryByText("Ken's iPhone")).toBeNull();
  });

  it("shows four paired phones, then scrolls", async () => {
    const top = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetTop")!;
    // jsdom has no layout: give each row 64px.
    Object.defineProperty(HTMLElement.prototype, "offsetTop", {
      configurable: true,
      get(this: HTMLElement) {
        return [...(this.parentElement?.children ?? [])].indexOf(this) * 64;
      },
    });
    try {
      phone.state = {
        ...phone.state,
        phones: Array.from({ length: 6 }, (_, i) => ({
          id: `p${i}`,
          name: `Phone ${i}`,
          platform: "ios",
          pairedAt: 1,
          lastSeenAt: null,
          connected: false,
        })),
      };
      render(<RemotePage />);
      await settle();
      const list = document.querySelector<HTMLElement>(".phone-list")!;
      expect(list.children).toHaveLength(6);
      expect(list.style.maxHeight).toBe("256px");
    } finally {
      Object.defineProperty(HTMLElement.prototype, "offsetTop", top);
    }
  });

  it("lists connected phones first, then by when each was last seen, with its status", async () => {
    const now = Date.now();
    const p = (id: string, lastSeenAt: number | null, connected = false) => ({
      id,
      name: id,
      platform: "ios",
      pairedAt: 1,
      lastSeenAt,
      connected,
    });
    phone.state = {
      ...phone.state,
      phones: [
        p("Four days", now - 4 * 86_400_000),
        p("Never", null),
        p("Live", now - 60_000, true),
        p("Hours", now - 36 * 3_600_000),
      ],
    };
    render(<RemotePage />);
    await settle();

    const rows = [...document.querySelectorAll(".phone-list .cs-row")];
    expect(rows.map((r) => r.querySelector("b")?.textContent)).toEqual([
      "Live",
      "Hours",
      "Four days",
      "Never",
    ]);
    expect(rows.map((r) => r.querySelector(".cs-val")?.textContent)).toEqual([
      "Connected",
      "Not connected",
      "Not connected",
      "Not connected",
    ]);
    expect(rows[3]!.textContent).toContain("Never connected");
  });

  it("points to the iPhone app on TestFlight, by link or by QR code", async () => {
    render(<RemotePage />);
    await settle();
    expect(screen.getByText("GG Coder for iPhone")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /TestFlight/ }));
    expect(openUrl).toHaveBeenCalledWith("https://testflight.apple.com/join/gHGMuU1K");
    fireEvent.click(screen.getByRole("button", { name: "QR code" }));
    const dialog = screen.getByRole("dialog", { name: "Get GG Coder for iPhone" });
    expect(within(dialog).getByRole("img", { name: /TestFlight link/ })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(startPhonePairing).not.toHaveBeenCalled();
  });
});
