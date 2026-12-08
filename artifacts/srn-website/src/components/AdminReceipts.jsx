import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileText, Loader2, RotateCw, Search } from "lucide-react";
import { useAuth } from "../context/AuthContext";

const TYPES = [
  { value: "", label: "All" },
  { value: "DONATION", label: "Donations" },
  { value: "MEMBERSHIP", label: "Memberships" },
];

const inr = n => `₹${Number(n).toLocaleString("en-IN")}`;
const day = d => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const METHOD = { RAZORPAY: "Online", "UPI (Manual)": "UPI/Online (Manual)", "Bank Transfer": "Bank" };

/**
 * Admin: official receipts for every approved donation and membership payment (UPI, bank and
 * online). Each PDF is generated on request by the backend, the same receipt donors and members
 * receive by email.
 */
export default function AdminReceipts() {
  const { API_BASE } = useAuth();
  const [type, setType] = useState("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(null);
  const [downloadError, setDownloadError] = useState("");
  const requestId = useRef(0);

  const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem("accessToken")}` });

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true); setError("");
    try {
      const params = new URLSearchParams();
      if (type) params.set("type", type);
      if (search) params.set("q", search);
      const res = await fetch(`${API_BASE}/api/receipts/admin?${params}`, { credentials: "include", headers: authHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || `Request failed (HTTP ${res.status})`);
      if (id === requestId.current) setRows(data.data || []);
    } catch (err) {
      if (id === requestId.current) setError(err.message);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [API_BASE, type, search]);

  useEffect(() => { load(); }, [load]);

  // Search as the admin types, without a request on every key press.
  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 350);
    return () => clearTimeout(t);
  }, [query]);

  const download = async row => {
    setDownloading(row.key); setDownloadError("");
    try {
      const res = await fetch(`${API_BASE}/api/receipts/admin/${encodeURIComponent(row.key)}/pdf`, { credentials: "include", headers: authHeaders() });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `Download failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")?.[1] || "SRN_Receipt.pdf";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setDownloadError(`${row.name}: ${err.message}`);
    } finally {
      setDownloading(null);
    }
  };

  const total = rows.reduce((sum, r) => sum + Number(r.amount), 0);

  return (
    <div className="bg-white/70 backdrop-blur-xl p-6 sm:p-8 rounded-[2rem] border border-white/80 shadow-sm text-left">
      <div className="flex flex-wrap justify-between items-start gap-4 mb-6 pb-4 border-b border-gray-100">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-bold text-[#2C1810] font-serif">Receipts</h2>
          <p className="text-sm text-[#7A5C45] mt-1">
            Download the official receipt for any approved donation or membership payment (UPI, bank transfer and online). Pending or rejected payments appear here once they are approved in Payment Reviews.
          </p>
        </div>
        <button type="button" onClick={load} disabled={loading} aria-label="Reload receipts" title="Reload receipts"
          className="p-2.5 bg-white text-[#7A5C45] hover:text-[#E8622A] rounded-xl border border-gray-200 hover:border-orange-200 shadow-sm disabled:opacity-50">
          <RotateCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
        </button>
      </div>

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div role="group" aria-label="Receipt type" className="inline-flex rounded-xl border border-gray-200 bg-white p-1">
          {TYPES.map(t => (
            <button key={t.value || "all"} type="button" onClick={() => setType(t.value)} aria-pressed={type === t.value}
              className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors ${type === t.value ? "bg-[#E8622A] text-white" : "text-[#5C3A1E] hover:bg-orange-50"}`}>
              {t.label}
            </button>
          ))}
        </div>
        <label className="relative block sm:w-80">
          <span className="sr-only">Search receipts</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#B89070]" aria-hidden="true" />
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Name, email, phone, UTR or receipt no."
            className="w-full rounded-xl border border-[#E8D5B8] bg-white py-2.5 pl-9 pr-3 text-sm text-[#2C1810] focus:outline-none focus:ring-2 focus:ring-[#E8622A]/40 focus:border-[#E8622A]" />
        </label>
      </div>

      {error && (
        <div role="alert" className="mb-5 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <p className="font-bold">Could not load receipts.</p>
          <p className="mt-1 break-words">{error}</p>
        </div>
      )}
      {downloadError && (
        <div role="alert" className="mb-5 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <p className="font-bold">Could not download the receipt.</p>
          <p className="mt-1 break-words">{downloadError}</p>
        </div>
      )}

      {loading && rows.length === 0 ? (
        <div className="flex justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-[#E8622A]" aria-label="Loading receipts" /></div>
      ) : rows.length === 0 && !error ? (
        <p className="py-10 text-center text-[#7A5C45]">{search ? "No receipts match your search." : "No approved payments yet."}</p>
      ) : (
        <>
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-[#7A5C45]">
            {rows.length} {rows.length === 1 ? "receipt" : "receipts"} · {inr(total)}
          </p>
          <ul className="space-y-3" aria-label="Receipts">
            {rows.map(row => (
              <li key={row.key} className="flex flex-col gap-3 rounded-2xl border border-white bg-gradient-to-r from-white/70 to-white/40 p-4 shadow-sm sm:flex-row sm:items-center sm:gap-4">
                <div className="flex h-12 w-12 flex-none items-center justify-center rounded-2xl border border-orange-200 bg-gradient-to-br from-orange-50 to-orange-100 text-[#E8622A]">
                  <FileText className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${row.type === "DONATION" ? "bg-emerald-100 text-emerald-800" : "bg-blue-100 text-blue-800"}`}>
                      {row.type === "DONATION" ? "Donation" : "Membership"}
                    </span>
                    <span className="text-[11px] font-semibold text-[#7A5C45]">{day(row.date)} · {METHOD[row.method] || row.method}</span>
                  </div>
                  <h4 className="mt-1 font-bold text-[#2C1810] break-words">{row.name} <span className="font-black text-[#E8622A]">{inr(row.amount)}</span></h4>
                  <p className="text-xs text-[#7A5C45] break-all">
                    {[row.email, row.phone].filter(Boolean).join(" · ")}
                  </p>
                  <p className="text-xs text-[#7A5C45] break-all">Receipt {row.receiptNumber} · Ref {row.reference}</p>
                </div>
                <button type="button" onClick={() => download(row)} disabled={downloading !== null}
                  aria-label={`Download receipt for ${row.name}, ${inr(row.amount)}`}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#E8622A] px-4 py-2.5 text-sm font-bold text-white shadow-md hover:bg-[#D4551E] disabled:opacity-50">
                  {downloading === row.key ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
                  {downloading === row.key ? "Preparing…" : "Download PDF"}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
