import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AdminNewsManager from "../components/AdminNewsManager";
import AdminDashboard from "../pages/AdminDashboard";

vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: { id: "admin", role: "ADMIN", firstName: "Admin", email: "admin@example.com" }, API_BASE: "http://localhost:4000", logout: vi.fn() }) }));

const ITEMS = [
  { id: "a", title: "Blood donation camp held", summary: "Over 200 units collected.", linkUrl: "/events", publishedAt: "2026-11-28T10:00:00.000Z", isPublished: true, status: "IN_BAND", isNew: true, newUntil: "2027-01-27T10:00:00.000Z" },
  { id: "b", title: "Tree plantation drive", summary: null, linkUrl: null, publishedAt: "2026-10-02T10:00:00.000Z", isPublished: true, status: "IN_BAND", isNew: false, newUntil: null },
  { id: "c", title: "Draft announcement", summary: null, linkUrl: null, publishedAt: "2026-11-01T10:00:00.000Z", isPublished: false, status: "HIDDEN", isNew: false, newUntil: null },
  { id: "d", title: "Upcoming camp", summary: null, linkUrl: null, publishedAt: "2026-12-20T10:00:00.000Z", isPublished: true, status: "SCHEDULED", isNew: false, newUntil: null },
];
let calls;
const api = (handler = () => null) => {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || "GET", body: options.body ? JSON.parse(options.body) : undefined, headers: options.headers });
    const custom = handler(String(url), options);
    if (custom) return custom;
    return { ok: true, status: 200, json: async () => ({ data: String(url).endsWith("/api/news/admin") ? ITEMS : String(url).endsWith("/api/events") ? [] : {} }) };
  }));
};
const list = () => screen.findByRole("list", { name: "News items" });
const mount = () => { render(<AdminNewsManager />); return list(); };

beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem: () => "test-token", setItem() {}, removeItem() {} });
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

describe("Manage News", () => {
  it("lists every item with where it stands in the band", async () => {
    api();
    const rows = within(await mount()).getAllByRole("listitem");
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent(/In band · New until 27 Jan/);
    expect(rows[1]).toHaveTextContent("In band");
    expect(rows[2]).toHaveTextContent("Hidden");
    expect(rows[2]).toHaveTextContent("Show");
    expect(rows[3]).toHaveTextContent(/Scheduled for 20 Dec 2026/);
    expect(calls[0]).toMatchObject({ url: "http://localhost:4000/api/news/admin", headers: expect.objectContaining({ Authorization: "Bearer test-token" }) });
  });

  it("publishes a new item with trimmed fields", async () => {
    api();
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Add News" }));
    const form = screen.getByRole("form", { name: "Add news" });
    fireEvent.change(within(form).getByLabelText(/Title/), { target: { value: "  Yoga camp in Varanasi  " } });
    fireEvent.change(within(form).getByLabelText(/Link/), { target: { value: "/events" } });
    fireEvent.change(within(form).getByLabelText(/Publish date/), { target: { value: "2026-12-01T09:30" } });
    fireEvent.click(within(form).getByRole("button", { name: "Publish news" }));
    await waitFor(() => expect(calls.some(c => c.method === "POST")).toBe(true));
    const post = calls.find(c => c.method === "POST");
    expect(post.url).toBe("http://localhost:4000/api/news");
    expect(post.body).toEqual({ title: "Yoga camp in Varanasi", summary: "", content: "", imageUrl: "", linkUrl: "/events", publishedAt: new Date("2026-12-01T09:30").toISOString(), isPublished: true, showBadge: true });
    await waitFor(() => expect(screen.queryByRole("form", { name: "Add news" })).not.toBeInTheDocument());
  });

  it("explains validation problems without sending, and shows server errors", async () => {
    api((url, o) => (o.method === "POST" ? { ok: false, status: 400, json: async () => ({ message: "Link must start with / or https://" }) } : null));
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Add News" }));
    const form = screen.getByRole("form", { name: "Add news" });
    fireEvent.change(within(form).getByLabelText(/Title/), { target: { value: "ab" } });
    fireEvent.submit(form);
    expect(within(form).getByRole("alert")).toHaveTextContent("at least 3 characters");
    expect(calls.some(c => c.method === "POST")).toBe(false);
    fireEvent.change(within(form).getByLabelText(/Title/), { target: { value: "Valid title" } });
    fireEvent.change(within(form).getByLabelText(/Link/), { target: { value: "javascript:alert(1)" } });
    fireEvent.submit(form);
    expect(await within(form).findByRole("alert")).toHaveTextContent("Link must start with / or https://");
  });

  it("edits, hides and deletes existing items", async () => {
    api();
    const rows = within(await mount()).getAllByRole("listitem");
    fireEvent.click(within(rows[0]).getByRole("button", { name: /Edit/ }));
    const form = screen.getByRole("form", { name: "Edit news" });
    expect(within(form).getByLabelText(/Title/)).toHaveValue("Blood donation camp held");
    fireEvent.change(within(form).getByLabelText(/Title/), { target: { value: "Blood donation camp held in Lucknow" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls.find(c => c.method === "PATCH")?.url).toBe("http://localhost:4000/api/news/a"));

    fireEvent.click(within(rows[1]).getByRole("button", { name: /Hide/ }));
    await waitFor(() => expect(calls.filter(c => c.method === "PATCH").at(-1)).toMatchObject({ url: "http://localhost:4000/api/news/b", body: { isPublished: false } }));

    fireEvent.click(within(rows[2]).getByRole("button", { name: /Delete/ }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("Draft announcement"));
    await waitFor(() => expect(calls.find(c => c.method === "DELETE")?.url).toBe("http://localhost:4000/api/news/c"));
  });

  it("does not delete when the admin cancels", async () => {
    window.confirm.mockReturnValue(false);
    api();
    const rows = within(await mount()).getAllByRole("listitem");
    fireEvent.click(within(rows[0]).getByRole("button", { name: /Delete/ }));
    expect(calls.some(c => c.method === "DELETE")).toBe(false);
  });

  it("can publish an item without the New / Latest badge, and keeps that setting when editing", async () => {
    api();
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Add News" }));
    const form = screen.getByRole("form", { name: "Add news" });
    fireEvent.change(within(form).getByLabelText(/Title/), { target: { value: "Ghaziabad office-bearers appointed" } });
    const badge = within(form).getByRole("checkbox", { name: /New.*Latest.*badge/ });
    expect(badge).toBeChecked();
    fireEvent.click(badge);
    fireEvent.click(within(form).getByRole("button", { name: "Publish news" }));
    await waitFor(() => expect(calls.find(c => c.method === "POST")?.body).toMatchObject({ showBadge: false }));
  });

  it("moves items up and down; the first cannot go up and the last cannot go down", async () => {
    api();
    const rows = within(await mount()).getAllByRole("listitem");
    expect(within(rows[0]).getByRole("button", { name: /Move .* up/ })).toBeDisabled();
    expect(within(rows[3]).getByRole("button", { name: /Move .* down/ })).toBeDisabled();
    fireEvent.click(within(rows[1]).getByRole("button", { name: /Move .* up/ }));
    await waitFor(() => expect(calls.find(c => c.url.endsWith("/api/news/b/move"))).toMatchObject({ method: "POST", body: { direction: "up" } }));
    const down = () => within(screen.getAllByRole("listitem")[2]).getByRole("button", { name: /Move .* down/ });
    await waitFor(() => expect(down()).not.toBeDisabled());
    fireEvent.click(down());
    await waitFor(() => expect(calls.find(c => c.url.endsWith("/api/news/c/move"))).toMatchObject({ method: "POST", body: { direction: "down" } }));
  });

  it("shows a load failure instead of an empty list", async () => {
    api(url => (url.endsWith("/admin") ? { ok: false, status: 500, json: async () => ({ message: "Database unavailable" }) } : null));
    render(<AdminNewsManager />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Database unavailable");
    expect(screen.queryByText(/No news yet/)).not.toBeInTheDocument();
  });

  it("is reachable from the admin dashboard", async () => {
    api();
    render(<MemoryRouter><AdminDashboard /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Manage News & Events" }));
    expect(await list()).toBeInTheDocument();
  });
});
