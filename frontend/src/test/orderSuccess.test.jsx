import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OrderSuccessModal } from "../components/OrderSuccessModal";
import {
  isSuccessSoundEnabled,
  playOrderSuccessChime,
  setSuccessSoundEnabled,
} from "../utils/successSound";

const SAMPLE_ORDER = {
  id: "TG-TEST-0042",
  total: 524,
  restaurant: { name: "Grill Cafe 59" },
  items: [
    { dishId: "D1472", quantity: 2 },
    { dishId: "D1471", quantity: 1 },
  ],
};

/** Minimal Web Audio double that records created oscillators. */
function installFakeAudioContext() {
  const state = { contexts: 0, oscillators: 0 };
  class FakeAudioContext {
    constructor() {
      state.contexts += 1;
      this.state = "running";
      this.currentTime = 0;
      this.destination = {};
    }
    createOscillator() {
      state.oscillators += 1;
      return {
        type: "",
        frequency: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
    }
    createGain() {
      return {
        gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
      };
    }
    close() {
      return Promise.resolve();
    }
  }
  vi.stubGlobal("AudioContext", FakeAudioContext);
  return state;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("order success overlay", () => {
  it("does not render when closed or when no confirmed order id exists", () => {
    const { rerender } = render(
      <OrderSuccessModal
        open={false}
        order={SAMPLE_ORDER}
        onTrackOrder={vi.fn()}
        onContinueBrowsing={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("order-success-modal")).not.toBeInTheDocument();

    rerender(
      <OrderSuccessModal
        open
        order={null}
        onTrackOrder={vi.fn()}
        onContinueBrowsing={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("order-success-modal")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Order placed successfully!" })).not.toBeInTheDocument();
  });

  it("shows the success heading, real order id, item count and total", () => {
    installFakeAudioContext();
    render(
      <OrderSuccessModal
        open
        order={SAMPLE_ORDER}
        onTrackOrder={vi.fn()}
        onContinueBrowsing={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const modal = screen.getByTestId("order-success-modal");
    expect(modal).toHaveAttribute("role", "dialog");
    expect(modal).toHaveAttribute("aria-modal", "true");
    expect(screen.getByRole("heading", { name: "Order placed successfully!" })).toBeInTheDocument();
    expect(screen.getByTestId("order-success-id")).toHaveTextContent("TG-TEST-0042");
    expect(screen.getByText(/3 items · ₹524/)).toBeInTheDocument();
    expect(screen.getByText(/Your order from Grill Cafe 59 has been received/)).toBeInTheDocument();
  });

  it("offers Track Order and Continue Browsing actions, plus close and Escape", async () => {
    installFakeAudioContext();
    const user = userEvent.setup();
    const onTrackOrder = vi.fn();
    const onContinueBrowsing = vi.fn();
    const onClose = vi.fn();
    render(
      <OrderSuccessModal
        open
        order={SAMPLE_ORDER}
        onTrackOrder={onTrackOrder}
        onContinueBrowsing={onContinueBrowsing}
        onClose={onClose}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Track Order" }));
    expect(onTrackOrder).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Continue Browsing" }));
    expect(onContinueBrowsing).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Close confirmation" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("copies the order id when the copy button is pressed", async () => {
    installFakeAudioContext();
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(
      <OrderSuccessModal
        open
        order={SAMPLE_ORDER}
        onTrackOrder={vi.fn()}
        onContinueBrowsing={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Copy order ID" }));
    expect(writeText).toHaveBeenCalledWith("TG-TEST-0042");
    expect(await screen.findByRole("button", { name: "Order ID copied" })).toBeInTheDocument();
  });

  it("plays the optional chime once per confirmed order and obeys the mute toggle", async () => {
    const state = installFakeAudioContext();
    const user = userEvent.setup();
    const { rerender } = render(
      <OrderSuccessModal
        open
        order={SAMPLE_ORDER}
        onTrackOrder={vi.fn()}
        onContinueBrowsing={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => expect(state.contexts).toBe(1));
    expect(state.oscillators).toBe(3);

    // Re-rendering the same confirmed order must not replay the chime.
    rerender(
      <OrderSuccessModal
        open
        order={{ ...SAMPLE_ORDER }}
        onTrackOrder={vi.fn()}
        onContinueBrowsing={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(state.contexts).toBe(1);

    // Mute the sound, then a new order must not create audio.
    await user.click(screen.getByRole("button", { name: "Mute success sound" }));
    expect(isSuccessSoundEnabled()).toBe(false);
    expect(localStorage.getItem("twiggy-genie-success-sound")).toBe("off");

    rerender(
      <OrderSuccessModal
        open
        order={{ ...SAMPLE_ORDER, id: "TG-TEST-0043" }}
        onTrackOrder={vi.fn()}
        onContinueBrowsing={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(state.contexts).toBe(1);
  });
});

describe("success sound utility", () => {
  it("defaults to enabled, persists mute, and stays silent without Web Audio", () => {
    vi.stubGlobal("AudioContext", undefined);
    expect(isSuccessSoundEnabled()).toBe(true);

    setSuccessSoundEnabled(false);
    expect(isSuccessSoundEnabled()).toBe(false);
    expect(playOrderSuccessChime()).toBe(false);

    setSuccessSoundEnabled(true);
    // No AudioContext in jsdom: returns false and never throws.
    expect(playOrderSuccessChime()).toBe(false);
    expect(isSuccessSoundEnabled()).toBe(true);
  });

  it("returns false while muted even when Web Audio exists", () => {
    const state = installFakeAudioContext();
    setSuccessSoundEnabled(false);
    expect(playOrderSuccessChime()).toBe(false);
    expect(state.contexts).toBe(0);
  });
});
