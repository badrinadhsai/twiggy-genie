import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import { configure } from "@testing-library/dom";
import { ReadableStream as NodeReadableStream } from "node:stream/web";
import { mockFetch, resetMockDb } from "./mockBackend";

// jsdom does not expose the Web Streams API that fetch responses use in
// browsers. The SSE mock and the streaming client rely on it, so bridge it from
// Node's standard library in tests only.
if (typeof globalThis.ReadableStream === "undefined") {
  globalThis.ReadableStream = NodeReadableStream;
}
if (typeof window !== "undefined" && typeof window.ReadableStream === "undefined") {
  window.ReadableStream = NodeReadableStream;
}

// Frontend tests exercise the real API service layer against an in-memory
// double of the Express/PostgreSQL backend (see mockBackend.js).
vi.stubGlobal("fetch", vi.fn(mockFetch));

// Animated portals (drawer, dialogs, toasts) unmount after a short exit
// transition, so async queries get a little more headroom than the 1s default.
configure({ asyncUtilTimeout: 4000 });

// The demo UI is designed for reduced-motion users too, so tests run with
// prefers-reduced-motion enabled. This keeps scroll-reveal wrappers as plain
// elements and makes motion-driven dialogs render predictably in jsdom.
function createMediaQueryList(query) {
  const listeners = new Set();
  return {
    matches: /prefers-reduced-motion:\s*reduce/i.test(query),
    media: query,
    onchange: null,
    addEventListener(type, listener) {
      if (type === "change") listeners.add(listener);
    },
    removeEventListener(type, listener) {
      if (type === "change") listeners.delete(listener);
    },
    addListener(listener) {
      listeners.add(listener);
    },
    removeListener(listener) {
      listeners.delete(listener);
    },
    dispatchEvent() {
      return false;
    },
  };
}

Object.defineProperty(window, "matchMedia", {
  writable: true,
  configurable: true,
  value: vi.fn((query) => createMediaQueryList(query)),
});

class MockIntersectionObserver {
  constructor(callback) {
    this.callback = callback;
    this.elements = new Set();
  }

  observe(element) {
    this.elements.add(element);
    this.callback(
      [{ target: element, isIntersecting: true, intersectionRatio: 1, boundingClientRect: {} }],
      this,
    );
  }

  unobserve(element) {
    this.elements.delete(element);
  }

  disconnect() {
    this.elements.clear();
  }

  takeRecords() {
    return [];
  }
}

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

if (!("IntersectionObserver" in window)) {
  window.IntersectionObserver = MockIntersectionObserver;
  globalThis.IntersectionObserver = MockIntersectionObserver;
}
if (!("ResizeObserver" in window)) {
  window.ResizeObserver = MockResizeObserver;
  globalThis.ResizeObserver = MockResizeObserver;
}

window.scrollTo = vi.fn();
window.HTMLElement.prototype.scrollIntoView = vi.fn();

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  resetMockDb();
  document.body.style.overflow = "";
});
