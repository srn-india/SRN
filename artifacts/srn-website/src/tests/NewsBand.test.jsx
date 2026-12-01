import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import NewsBand, { CLOSED_KEY, ROTATE_MS } from "../components/NewsBand";

let lang = "en";
vi.mock("../context/LanguageContext", () => ({ useLanguage: () => ({ lang }) }));

const news = (n, extra = {}) => ({ id: `n${n}`, title: `News headline ${n}`, summary: `Summary ${n}`, linkUrl: null, publishedAt: `2026-11-${String(30 - n).padStart(2, "0")}T10:00:00.000Z`, isNew: n <= 2, ...extra });
const FIVE = [1, 2, 3, 4, 5].map(n => news(n));
let reduced = false;

const serve = (data, ok = true) => vi.stubGlobal("fetch", vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => ({ data }) })));
const mount = async () => {
  render(<MemoryRouter><NewsBand /></MemoryRouter>);
  return screen.findByRole("region", { name: lang === "en" ? "Latest news" : "ताज़ा ख़बर" });
};
const headline = band => within(band).getByText(/News headline \d/).textContent;

beforeEach(() => {
  lang = "en";
  reduced = false;
  sessionStorage.clear();
  vi.stubGlobal("matchMedia", q => ({ matches: reduced && q.includes("reduce"), addEventListener() {}, removeEventListener() {} }));
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); document.body.style.paddingBottom = ""; });

describe("News band", () => {
  it("shows the five latest items, the first two with a New badge, fixed to the screen bottom", async () => {
    serve([...FIVE, news(6)]);
    const band = await mount();
    expect(band.parentElement).toBe(document.body); // portal: escapes the transformed page wrapper
    expect(band.className).toMatch(/fixed/);
    expect(within(band).getByText("ताज़ा ख़बर")).toBeInTheDocument();
    expect(within(band).getByText("1 / 5")).toBeInTheDocument();
    expect(headline(band)).toBe("News headline 1");
    expect(within(band).getByText("New")).toBeInTheDocument();
    fireEvent.click(within(band).getByRole("button", { name: "Next news" }));
    expect(within(band).getByText("New")).toBeInTheDocument();
    fireEvent.click(within(band).getByRole("button", { name: "Next news" }));
    expect(headline(band)).toBe("News headline 3");
    expect(within(band).queryByText("New")).not.toBeInTheDocument();
  });

  it("moves to the next item every few seconds and wraps around", async () => {
    serve(FIVE.slice(0, 2));
    const band = await mount();
    act(() => { vi.advanceTimersByTime(ROTATE_MS); });
    expect(headline(band)).toBe("News headline 2");
    act(() => { vi.advanceTimersByTime(ROTATE_MS); });
    expect(headline(band)).toBe("News headline 1");
  });

  it("stops moving while hovered or focused, and when paused", async () => {
    serve(FIVE);
    const band = await mount();
    fireEvent.mouseEnter(band);
    act(() => { vi.advanceTimersByTime(ROTATE_MS * 3); });
    expect(headline(band)).toBe("News headline 1");
    fireEvent.mouseLeave(band);
    const pause = within(band).getByRole("button", { name: "Pause news" });
    fireEvent.click(pause);
    fireEvent.blur(pause);
    expect(within(band).getByRole("button", { name: "Resume news" })).toHaveAttribute("aria-pressed", "true");
    act(() => { vi.advanceTimersByTime(ROTATE_MS * 3); });
    expect(headline(band)).toBe("News headline 1");
  });

  it("never moves on its own for visitors who prefer reduced motion", async () => {
    reduced = true;
    serve(FIVE);
    const band = await mount();
    expect(within(band).queryByRole("button", { name: /Pause news/ })).not.toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(ROTATE_MS * 3); });
    expect(headline(band)).toBe("News headline 1");
    fireEvent.click(within(band).getByRole("button", { name: "Previous news" }));
    expect(headline(band)).toBe("News headline 5");
  });

  it("can be hidden for the visit, and comes back when newer news is published", async () => {
    serve(FIVE);
    const band = await mount();
    expect(document.body.style.paddingBottom).not.toBe("");
    fireEvent.click(within(band).getByRole("button", { name: "Hide news" }));
    expect(screen.queryByRole("region", { name: "Latest news" })).not.toBeInTheDocument();
    expect(sessionStorage.getItem(CLOSED_KEY)).toBe("n1");
    expect(document.body.style.paddingBottom).toBe("");
  });

  it("stays hidden after a reload in the same visit unless the newest item changed", async () => {
    sessionStorage.setItem(CLOSED_KEY, "n1");
    serve(FIVE);
    const { container } = render(<MemoryRouter><NewsBand /></MemoryRouter>);
    await act(async () => {});
    expect(screen.queryByRole("region", { name: "Latest news" })).not.toBeInTheDocument();
    container.remove();
    serve([news(0, { id: "fresh", title: "News headline 0" }), ...FIVE]);
    expect(await mount()).toBeInTheDocument();
  });

  it("links to site pages and opens outside links safely", async () => {
    serve([news(1, { linkUrl: "/events" }), news(2, { linkUrl: "https://example.org/story" })]);
    const band = await mount();
    expect(within(band).getByRole("link", { name: "News headline 1" })).toHaveAttribute("href", "/events");
    fireEvent.click(within(band).getByRole("button", { name: "Next news" }));
    const out = within(band).getByRole("link", { name: "News headline 2" });
    expect(out).toHaveAttribute("target", "_blank");
    expect(out).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("speaks Hindi when the site is in Hindi", async () => {
    lang = "hi";
    serve(FIVE);
    const band = await mount();
    expect(within(band).getByText("नया")).toBeInTheDocument();
    expect(within(band).getByRole("button", { name: "अगली ख़बर" })).toBeInTheDocument();
  });

  it.each([[[], true], [FIVE, false]])("renders nothing when there is no news or the request fails", async (data, ok) => {
    serve(data, ok);
    render(<MemoryRouter><NewsBand /></MemoryRouter>);
    await act(async () => {});
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    expect(document.body.style.paddingBottom).toBe("");
  });

  it("shows a single item without rotation controls", async () => {
    serve([news(1)]);
    const band = await mount();
    expect(within(band).queryByRole("button", { name: "Next news" })).not.toBeInTheDocument();
    expect(within(band).getByRole("button", { name: "Hide news" })).toBeInTheDocument();
  });
});
