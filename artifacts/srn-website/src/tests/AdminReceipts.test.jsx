import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AdminReceipts from "../components/AdminReceipts";
import AdminDashboard from "../pages/AdminDashboard";

vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: { id: "admin", role: "ADMIN", firstName: "Admin", email: "admin@example.com" }, API_BASE: "http://localhost:4000", logout: vi.fn() }) }));

const ROWS = [
  { key: "manual:mp-don", type: "DONATION", amount: 51000, date: "2026-12-05T10:00:00.000Z", method: "UPI (Manual)", reference: "426812345678", receiptNumber: "SRN/REC/2026-27/12345678", name: "Asha Kumar", email: "asha@example.com", phone: "9000000001" },
  { key: "online:pay-1", type: "MEMBERSHIP", amount: 999, date: "2026-12-07T10:00:00.000Z", method: "RAZORPAY", reference: "pay_ABC123", receiptNumber: "SRN/REC/2026-27/PAYABC12", name: "Meena Kumar", email: "meena@example.com", phone: null },
];
let calls;
const api = ({ list = ROWS, pdfOk = true } = {}) => {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url, options = {}) => {
    calls.push({ url: String(url), headers: options.headers });
    if (String(url).includes("/pdf")) {
      return pdfOk
        ? { ok: true, status: 200, blob: async () => new Blob(["%PDF"], { type: "application/pdf" }), headers: { get: () => 'attachment; filename="SRN_Donation_Receipt_Asha_Kumar_2026-12-05.pdf"' } }
        : { ok: false, status: 404, json: async () => ({ message: "Receipt not found, or the payment is not approved yet" }) };
    }
    return { ok: true, status: 200, json: async () => ({ data: list }) };
  }));
};

beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem: () => "test-token", setItem() {}, removeItem() {} });
  URL.createObjectURL = vi.fn(() => "blob:receipt");
  URL.revokeObjectURL = vi.fn();
});

describe("Admin receipts", () => {
  it("lists approved donations and memberships with their totals", async () => {
    api();
    render(<AdminReceipts />);
    const list = await screen.findByRole("list", { name: "Receipts" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("Donation")).toBeInTheDocument();
    expect(within(items[0]).getByText("₹51,000")).toBeInTheDocument();
    expect(within(items[1]).getByText("Membership")).toBeInTheDocument();
    expect(screen.getByText(/2 receipts · ₹51,999/)).toBeInTheDocument();
    expect(calls[0]).toMatchObject({ url: "http://localhost:4000/api/receipts/admin?", headers: { Authorization: "Bearer test-token" } });
  });

  it("filters by type and searches", async () => {
    api();
    render(<AdminReceipts />);
    await screen.findByRole("list", { name: "Receipts" });
    fireEvent.click(screen.getByRole("button", { name: "Memberships" }));
    await waitFor(() => expect(calls.at(-1).url).toBe("http://localhost:4000/api/receipts/admin?type=MEMBERSHIP"));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search receipts" }), { target: { value: " asha " } });
    await waitFor(() => expect(calls.at(-1).url).toBe("http://localhost:4000/api/receipts/admin?type=MEMBERSHIP&q=asha"));
  });

  it("downloads the PDF with the server's file name", async () => {
    api();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<AdminReceipts />);
    fireEvent.click(await screen.findByRole("button", { name: "Download receipt for Asha Kumar, ₹51,000" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(calls.find(c => c.url.includes("/pdf"))).toMatchObject({ url: "http://localhost:4000/api/receipts/admin/manual%3Amp-don/pdf", headers: { Authorization: "Bearer test-token" } });
    expect(click.mock.contexts[0].download).toBe("SRN_Donation_Receipt_Asha_Kumar_2026-12-05.pdf");
    click.mockRestore();
  });

  it("shows why a download failed", async () => {
    api({ pdfOk: false });
    render(<AdminReceipts />);
    fireEvent.click(await screen.findByRole("button", { name: /Download receipt for Asha Kumar/ }));
    expect(await screen.findByText(/not approved yet/)).toBeInTheDocument();
  });

  it("is a tab in the admin dashboard", async () => {
    api();
    render(<MemoryRouter><AdminDashboard /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Receipts" }));
    expect(await screen.findByRole("list", { name: "Receipts" })).toBeInTheDocument();
  });
});
