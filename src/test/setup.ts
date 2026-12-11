import '@testing-library/jest-dom/vitest';

// jsdom has neither; the command palette (cmdk) measures its list and scrolls the highlighted row into view.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub;
Element.prototype.scrollIntoView ??= () => undefined;
