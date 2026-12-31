import { cleanup, configure } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// what jsdom doesn't have, and the tests don't need
class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
vi.stubGlobal("ResizeObserver", Observer);
vi.stubGlobal("IntersectionObserver", Observer);
window.scrollTo = () => undefined;
Element.prototype.scrollIntoView = () => undefined;
window.matchMedia = query =>
  ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
  }) as unknown as MediaQueryList;

// these draw on a canvas
vi.mock("echarts-for-react", () => ({
  default: () => <div data-testid="chart" />,
}));
vi.mock("@cosmos.gl/graph", () => ({
  Graph: class {
    ready = Promise.resolve();
    constructor() {
      // every other method does nothing
      // oxlint-disable-next-line no-constructor-return
      return new Proxy(this, {
        get: (target, name) =>
          name in target
            ? target[name as keyof typeof target]
            : name === "getZoomLevel"
              ? () => 1
              : name === "getTrackedPointPositionsMap"
                ? () => new Map()
                : () => [],
      });
    }
  },
}));
vi.stubGlobal("fetch", () => Promise.reject(new Error("no network here")));

// there's nothing to scroll without a layout
Element.prototype.scrollBy = () => undefined;

// without all of the HTML of the page
configure({ getElementError: message => new Error(message ?? "") });
afterEach(cleanup);
