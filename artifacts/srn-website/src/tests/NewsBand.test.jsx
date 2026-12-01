import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import NewsBand, { CLOSED_KEY, MIN_LOOP_S } from "../components/NewsBand";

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
// The first copy of the running text is the one assistive technology reads; the second only completes the loop.
const readable = band => within(band).getAllByRole("listitem");

beforeEach(() => {
  lang = "en";
  reduced = false;
  sessionStorage.clear();
  vi.stubGlobal("matchMedia", q => ({ matches: reduced && q.includes("reduce"), addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { vi.unstubAllGlobals(); document.body.style.paddingBottom = ""; });

describe("News ticker", () => {
  it("runs all five latest items continuously, the first two with a New badge, fixed to the screen bottom", async () => {
    serve([...FIVE, news(6)]);
    const band = await mount();
    expect(band.parentElement).toBe(document.body); // portal: escapes the transformed page wrapper
    expect(band.className).toMatch(/fixed/);
    expect(within(band).getByText("ताज़ा ख़बर")).toBeInTheDocument();
    const items = readable(band);
    expect(items.map(li => within(li).getByText(/News headline/).textContent)).toEqual(["News headline 1", "News headline 2", "News headline 3", "News headline 4", "News headline 5"]);
    expect(items.map(li => !!within(li).queryByText("New"))).toEqual([true, true, false, false, false]);
    expect(band.querySelector("time")).toBeNull(); // dates are not shown in the ticker
    const track = within(band).getByTestId("news-track");
    expect(track.style.animation).toMatch(new RegExp(`srn-news-ticker ${MIN_LOOP_S}s linear infinite`));
    expect(track.style.animationPlayState).toBe("running");
  });

  it("repeats the text once for a seamless loop, hidden from screen readers and keyboard", async () => {
    serve([news(1, { linkUrl: "/events" })]);
    const band = await mount();
    const lists = band.querySelectorAll("ul");
    expect(lists).toHaveLength(2);
    expect(lists[0]).not.toHaveAttribute("aria-hidden");
    expect(lists[1]).toHaveAttribute("aria-hidden", "true");
    expect(lists[1].querySelector("a")).toHaveAttribute("tabindex", "-1");
    expect(within(band).getAllByRole("link")).toHaveLength(1);
  });

  it("has no previous, pause, next or counter controls — only a way to hide it", async () => {
    serve(FIVE);
    const band = await mount();
    expect(within(band).getAllByRole("button").map(b => b.getAttribute("aria-label"))).toEqual(["Hide news"]);
    expect(within(band).queryByText(/\d+ \/ \d+/)).not.toBeInTheDocument();
  });

  it("pauses while the pointer or keyboard focus is on the running text, so links can be used", async () => {
    serve([news(1, { linkUrl: "/events" }), news(2)]);
    const band = await mount();
    const ticker = within(band).getByTestId("news-ticker");
    const track = within(band).getByTestId("news-track");
    fireEvent.mouseEnter(ticker);
    expect(track.style.animationPlayState).toBe("paused");
    fireEvent.mouseLeave(ticker);
    expect(track.style.animationPlayState).toBe("running");
    fireEvent.focus(within(band).getByRole("link", { name: "News headline 1" }));
    expect(track.style.animationPlayState).toBe("paused");
  });

  it("does not move for visitors who prefer reduced motion; the strip scrolls by hand instead", async () => {
    reduced = true;
    serve(FIVE);
    const band = await mount();
    expect(within(band).queryByTestId("news-track")).not.toBeInTheDocument();
    expect(within(band).getByTestId("news-ticker").className).toMatch(/overflow-x-auto/);
    expect(band.querySelectorAll("ul")).toHaveLength(1);
    expect(readable(band)).toHaveLength(5);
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
    const out = within(band).getByRole("link", { name: "News headline 2" });
    expect(out).toHaveAttribute("target", "_blank");
    expect(out).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("speaks Hindi when the site is in Hindi", async () => {
    lang = "hi";
    serve(FIVE);
    const band = await mount();
    expect(within(band).getAllByText("नया").length).toBeGreaterThanOrEqual(2);
    expect(within(band).getByRole("button", { name: "ख़बरें छिपाएँ" })).toBeInTheDocument();
  });

  it.each([[[], true], [FIVE, false]])("renders nothing when there is no news or the request fails", async (data, ok) => {
    serve(data, ok);
    render(<MemoryRouter><NewsBand /></MemoryRouter>);
    await act(async () => {});
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    expect(document.body.style.paddingBottom).toBe("");
  });
});
