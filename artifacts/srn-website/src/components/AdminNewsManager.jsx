import { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, ImagePlus, Pencil, Plus, RotateCw, Trash2, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";

const TITLE_MAX = 160;
const SUMMARY_MAX = 280;
const CONTENT_MAX = 10000;
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

// <input type="datetime-local"> works in local time without a zone.
const toLocalInput = date => {
  const d = new Date(date);
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fmt = (date, opts = { day: "numeric", month: "short", year: "numeric" }) => new Date(date).toLocaleDateString("en-IN", opts);
const emptyForm = () => ({ id: null, title: "", summary: "", content: "", imageUrl: "", linkUrl: "", publishedAt: toLocalInput(new Date()), isPublished: true, showBadge: true });

function StatusChip({ item }) {
  const base = "inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold";
  if (item.status === "IN_BAND" && item.isNew) return <span className={`${base} bg-[#E8622A] text-white`}>In band · New until {fmt(item.newUntil, { day: "numeric", month: "short" })}</span>;
  if (item.status === "IN_BAND") return <span className={`${base} bg-emerald-100 text-emerald-800`}>In band</span>;
  if (item.status === "SCHEDULED") return <span className={`${base} bg-blue-100 text-blue-800`}>Scheduled for {fmt(item.publishedAt)}</span>;
  if (item.status === "HIDDEN") return <span className={`${base} bg-gray-200 text-gray-700`}>Hidden</span>;
  return <span className={`${base} bg-gray-100 text-gray-600`}>Not in band · 5 newer items</span>;
}

export default function AdminNewsManager() {
  const { API_BASE } = useAuth();
  const [news, setNews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [form, setForm] = useState(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [uploading, setUploading] = useState(false);

  const call = useCallback(async (path, options = {}) => {
    const res = await fetch(`${API_BASE}/api/news${path}`, {
      ...options,
      credentials: "include",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("accessToken")}`, ...options.headers },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || `Request failed (HTTP ${res.status})`);
    return data.data;
  }, [API_BASE]);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setNews(await call("/admin")); }
    catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }, [call]);

  useEffect(() => { load(); }, [load]);

  // The picture is uploaded on its own first; the address that comes back is saved with the item.
  const uploadImage = async event => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) { setFormError("Choose an image file (JPG, PNG or WebP)."); return; }
    if (file.size > IMAGE_MAX_BYTES) { setFormError("The picture must be 5 MB or smaller."); return; }
    setUploading(true); setFormError("");
    try {
      const body = new FormData();
      body.append("image", file);
      const res = await fetch(`${API_BASE}/api/news/image`, {
        method: "POST", body, credentials: "include",
        headers: { Authorization: `Bearer ${localStorage.getItem("accessToken")}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || `Upload failed (HTTP ${res.status})`);
      setForm(f => (f ? { ...f, imageUrl: data.data.url } : f));
    } catch (err) { setFormError(err.message); }
    finally { setUploading(false); }
  };

  const save = async event => {
    event.preventDefault();
    if (saving || uploading) return;
    const title = form.title.trim();
    if (title.length < 3) { setFormError("Enter a title of at least 3 characters."); return; }
    setSaving(true); setFormError("");
    const body = { title, summary: form.summary.trim(), content: form.content.trim(), imageUrl: form.imageUrl, linkUrl: form.linkUrl.trim(), publishedAt: new Date(form.publishedAt).toISOString(), isPublished: form.isPublished, showBadge: form.showBadge };
    try {
      await call(form.id ? `/${form.id}` : "", { method: form.id ? "PATCH" : "POST", body: JSON.stringify(body) });
      setForm(null);
      await load();
    } catch (err) { setFormError(err.message); }
    finally { setSaving(false); }
  };

  const act = async (item, kind) => {
    if (kind === "delete" && !window.confirm(`Delete "${item.title}"? This cannot be undone.`)) return;
    setBusyId(item.id); setError("");
    try {
      if (kind === "delete") await call(`/${item.id}`, { method: "DELETE" });
      else if (kind === "up" || kind === "down") await call(`/${item.id}/move`, { method: "POST", body: JSON.stringify({ direction: kind }) });
      else await call(`/${item.id}`, { method: "PATCH", body: JSON.stringify({ isPublished: !item.isPublished }) });
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusyId(null); }
  };

  const edit = item => {
    setFormError("");
    setForm({ id: item.id, title: item.title, summary: item.summary || "", content: item.content || "", imageUrl: item.imageUrl || "", linkUrl: item.linkUrl || "", publishedAt: toLocalInput(item.publishedAt), isPublished: item.isPublished, showBadge: item.showBadge !== false });
  };

  const input = "w-full rounded-xl border border-[#E8D5B8] bg-white px-4 py-2.5 text-sm text-[#2C1810] focus:outline-none focus:ring-2 focus:ring-[#E8622A]/40 focus:border-[#E8622A]";

  return (
    <div className="bg-white/70 backdrop-blur-xl p-6 sm:p-8 rounded-[2rem] border border-white/80 shadow-sm text-left">
      <div className="flex flex-wrap justify-between items-start gap-4 mb-6 pb-4 border-b border-gray-100">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-bold text-[#2C1810] font-serif">Manage News</h2>
          <p className="text-sm text-[#7A5C45] mt-1">
            Every published item is listed on the <b>News &amp; Events</b> page in the order below (new items go to the top; use the arrows to move them). The top 5 also run in the <b>News &amp; Events</b> band at the bottom of the home page; the first 2 carry a <b>New</b> badge for 60 days.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button type="button" onClick={load} disabled={loading} aria-label="Reload news" title="Reload news"
            className="p-2.5 bg-white text-[#7A5C45] hover:text-[#E8622A] rounded-xl border border-gray-200 hover:border-orange-200 shadow-sm disabled:opacity-50">
            <RotateCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => { setFormError(""); setForm(emptyForm()); }}
            className="flex items-center gap-2 bg-[#E8622A] hover:bg-[#D4551E] text-white px-5 py-2.5 rounded-xl font-bold text-sm shadow-md">
            <Plus className="w-4 h-4" aria-hidden="true" /> Add News
          </button>
        </div>
      </div>

      {form && (
        <form onSubmit={save} aria-label={form.id ? "Edit news" : "Add news"} className="mb-8 rounded-2xl border border-orange-200 bg-[#FFF9F2] p-5 sm:p-6 space-y-4">
          <h3 className="font-serif text-lg font-bold text-[#5C1010]">{form.id ? "Edit news" : "Add news"}</h3>
          <label className="block text-sm font-semibold text-[#2C1810]">Title
            <input className={`${input} mt-1.5`} value={form.title} maxLength={TITLE_MAX} required
              onChange={e => setForm({ ...form, title: e.target.value })} placeholder="e.g. Blood donation camp held in Lucknow" />
            <span className="mt-1 block text-right text-xs font-normal text-[#7A5C45]">{form.title.length} / {TITLE_MAX}</span>
          </label>
          <label className="block text-sm font-semibold text-[#2C1810]">Short summary <span className="font-normal text-[#7A5C45]">(optional, shown on wide screens)</span>
            <textarea className={`${input} mt-1.5 min-h-[72px]`} value={form.summary} maxLength={SUMMARY_MAX}
              onChange={e => setForm({ ...form, summary: e.target.value })} />
            <span className="mt-1 block text-right text-xs font-normal text-[#7A5C45]">{form.summary.length} / {SUMMARY_MAX}</span>
          </label>
          <label className="block text-sm font-semibold text-[#2C1810]">Full story <span className="font-normal text-[#7A5C45]">(optional, shown under "Read more" on the News &amp; Events page)</span>
            <textarea className={`${input} mt-1.5 min-h-[140px]`} value={form.content} maxLength={CONTENT_MAX}
              onChange={e => setForm({ ...form, content: e.target.value })} />
            <span className="mt-1 block text-right text-xs font-normal text-[#7A5C45]">{form.content.length} / {CONTENT_MAX}</span>
          </label>
          <div className="text-sm font-semibold text-[#2C1810]">
            <span>Picture <span className="font-normal text-[#7A5C45]">(optional, up to 5 MB)</span></span>
            {form.imageUrl ? (
              <div className="mt-1.5 flex items-center gap-3">
                <img src={form.imageUrl} alt="Selected news picture" className="h-20 w-32 rounded-xl border border-[#E8D5B8] object-cover" />
                <button type="button" onClick={() => setForm({ ...form, imageUrl: "" })}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-[#5C3A1E] hover:bg-gray-50">
                  <X className="h-3.5 w-3.5" aria-hidden="true" /> Remove picture
                </button>
              </div>
            ) : (
              <label className={`mt-1.5 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-[#E8622A]/50 bg-white px-4 py-2.5 text-sm font-semibold text-[#E8622A] hover:bg-orange-50 ${uploading ? "pointer-events-none opacity-60" : ""}`}>
                <ImagePlus className="h-4 w-4" aria-hidden="true" />
                {uploading ? "Uploading…" : "Upload picture"}
                <input type="file" accept="image/*" className="sr-only" onChange={uploadImage} disabled={uploading} />
              </label>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-semibold text-[#2C1810]">Link <span className="font-normal text-[#7A5C45]">(optional)</span>
              <input className={`${input} mt-1.5`} value={form.linkUrl} onChange={e => setForm({ ...form, linkUrl: e.target.value })} placeholder="/events or https://…" />
              <span className="mt-1 block text-xs font-normal text-[#7A5C45]">A page on this site starting with /, or a full https:// address.</span>
            </label>
            <label className="block text-sm font-semibold text-[#2C1810]">Publish date
              <input type="datetime-local" className={`${input} mt-1.5`} value={form.publishedAt} required onChange={e => setForm({ ...form, publishedAt: e.target.value })} />
              <span className="mt-1 block text-xs font-normal text-[#7A5C45]">A future date schedules it. The New badge counts 60 days from this date.</span>
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm font-semibold text-[#2C1810]">
            <input type="checkbox" checked={form.isPublished} onChange={e => setForm({ ...form, isPublished: e.target.checked })} className="h-4 w-4 accent-[#E8622A]" />
            Published (shown on the News &amp; Events page and the home page)
          </label>
          <label className="flex items-start gap-2 text-sm font-semibold text-[#2C1810]">
            <input type="checkbox" checked={form.showBadge} onChange={e => setForm({ ...form, showBadge: e.target.checked })} className="mt-0.5 h-4 w-4 accent-[#E8622A]" />
            <span>Show the <b>New</b> / <b>Latest</b> badge
              <span className="block text-xs font-normal text-[#7A5C45]">Untick to publish this item without any badge, even when it is the newest.</span>
            </span>
          </label>
          {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
          <div className="flex gap-3">
            <button type="submit" disabled={saving || uploading} className="bg-[#E8622A] hover:bg-[#D4551E] text-white px-5 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50">
              {saving ? "Saving…" : form.id ? "Save changes" : "Publish news"}
            </button>
            <button type="button" onClick={() => setForm(null)} disabled={saving} className="px-5 py-2.5 rounded-xl border border-gray-200 bg-white text-sm font-semibold text-[#7A5C45]">Cancel</button>
          </div>
        </form>
      )}

      {error && (
        <div role="alert" className="mb-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <p className="font-bold">Could not load or update news.</p>
          <p className="mt-1 break-words">{error}</p>
        </div>
      )}

      {loading && news.length === 0 ? (
        <div className="flex justify-center py-12"><div className="h-9 w-9 animate-spin rounded-full border-b-2 border-[#E8622A]" /></div>
      ) : news.length === 0 && !error ? (
        <p className="py-10 text-center text-[#7A5C45]">No news yet. Add the first item and it will appear on the News &amp; Events page and in the home page band.</p>
      ) : (
        <ul className="space-y-3" aria-label="News items">
          {news.map((item, index) => (
            <li key={item.id} className={`flex flex-col sm:flex-row sm:items-center gap-4 rounded-2xl border border-white bg-gradient-to-r from-white/70 to-white/40 p-4 sm:p-5 shadow-sm ${item.isPublished ? "" : "opacity-70"}`}>
              <div className="flex flex-none h-14 w-14 flex-col items-center justify-center rounded-2xl border border-orange-200 bg-gradient-to-br from-orange-50 to-orange-100 text-[#E8622A]">
                <span className="text-[10px] font-bold leading-none">{fmt(item.publishedAt, { month: "short" })}</span>
                <span className="text-lg font-black leading-none mt-0.5">{new Date(item.publishedAt).getDate()}</span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><StatusChip item={item} />{item.showBadge === false && <span className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-bold text-gray-600">No badge</span>}</div>
                <h4 className="mt-1.5 font-bold text-[#2C1810] text-base break-words">{item.title}</h4>
                {item.summary && <p className="mt-0.5 text-sm text-[#7A5C45] line-clamp-2">{item.summary}</p>}
                {item.linkUrl && <p className="mt-0.5 text-xs text-[#C04A18] break-all">{item.linkUrl}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <div className="inline-flex overflow-hidden rounded-xl border border-gray-200 bg-white">
                  <button type="button" onClick={() => act(item, "up")} disabled={index === 0 || busyId !== null}
                    aria-label={`Move "${item.title}" up`} title="Move up"
                    className="px-2.5 py-2 text-[#5C3A1E] hover:bg-orange-50 hover:text-[#E8622A] disabled:opacity-30 disabled:hover:bg-transparent">
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button type="button" onClick={() => act(item, "down")} disabled={index === news.length - 1 || busyId !== null}
                    aria-label={`Move "${item.title}" down`} title="Move down"
                    className="border-l border-gray-200 px-2.5 py-2 text-[#5C3A1E] hover:bg-orange-50 hover:text-[#E8622A] disabled:opacity-30 disabled:hover:bg-transparent">
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                <button type="button" onClick={() => edit(item)} disabled={busyId === item.id}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-orange-100 bg-white px-3 py-2 text-xs font-bold text-[#E8622A] hover:bg-orange-50 disabled:opacity-50">
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
                </button>
                <button type="button" onClick={() => act(item, "toggle")} disabled={busyId === item.id}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-[#5C3A1E] hover:bg-gray-50 disabled:opacity-50">
                  {item.isPublished ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
                  {item.isPublished ? "Hide" : "Show"}
                </button>
                <button type="button" onClick={() => act(item, "delete")} disabled={busyId === item.id}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-100 bg-white px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50">
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
