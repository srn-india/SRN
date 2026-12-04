import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Calendar, MapPin, ArrowRight, Users, Clock, Newspaper, ExternalLink, Loader2 } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import SectionHeader from "../components/SectionHeader";
import { useFadeIn } from "../hooks/useFadeIn";
import { useLanguage } from "../context/LanguageContext";
import { useAuth } from "../context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

const API = import.meta.env.VITE_API_URL;

function FadeSection({ children, delay = 0, className = "" }) {
  const ref = useFadeIn(0.1);
  return (
    <div ref={ref} className={`fade-in-section ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

const formatDate = (value, en) =>
  new Date(value).toLocaleDateString(en ? "en-IN" : "hi-IN", { day: "numeric", month: "long", year: "numeric" });

// A news link is either a page on this site ("/events") or an https:// address.
function NewsLink({ href, en, onNavigate }) {
  const cls = "inline-flex items-center gap-2 rounded-full border border-[#E8622A] px-5 py-2.5 text-sm font-semibold text-[#E8622A] hover:bg-[#E8622A] hover:text-white transition-colors";
  if (href.startsWith("/")) {
    return <Link to={href} onClick={onNavigate} className={cls}>{en ? "View page" : "पृष्ठ देखें"} <ArrowRight className="w-4 h-4" /></Link>;
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
      {en ? "Open link" : "लिंक खोलें"} <ExternalLink className="w-4 h-4" />
    </a>
  );
}

const NEW_DAYS = 60;
// Same rule as the home page band: the newest two items are "new" for 60 days, unless the
// admin switched the item's badge off.
const isFresh = (item, index) => item.showBadge !== false && index < 2 && Date.now() - new Date(item.publishedAt).getTime() < NEW_DAYS * 24 * 60 * 60 * 1000;

function NewBadge({ en }) {
  return <span className="rounded-full bg-[#E8622A] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white shadow-sm">{en ? "New" : "नया"}</span>;
}

function DateChip({ value, en }) {
  const d = new Date(value);
  return (
    <div className="flex flex-col items-center rounded-lg bg-white/95 px-2.5 py-1 shadow-md backdrop-blur-sm">
      <span className="font-serif text-lg font-bold leading-none text-[#E8622A]">{d.getDate()}</span>
      <span className="mt-0.5 text-[10px] font-bold uppercase tracking-wide text-[#5C1010]">
        {d.toLocaleDateString(en ? "en-IN" : "hi-IN", { month: "short", year: "numeric" })}
      </span>
    </div>
  );
}

// Picture of a news item, or a branded panel when it has none. Posters are often tall, so the
// top of the picture (where the headline usually is) stays in view.
function NewsPicture({ item, className = "" }) {
  if (item.imageUrl) {
    return <img src={item.imageUrl} alt="" loading="lazy" className={`h-full w-full object-cover object-top transition-transform duration-700 ease-out group-hover:scale-105 ${className}`} />;
  }
  return (
    <div className={`relative flex h-full w-full items-center justify-center overflow-hidden bg-gradient-to-br from-[#5C1010] via-[#A8381A] to-[#E8622A] ${className}`}>
      <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10" />
      <div className="absolute -bottom-12 -left-8 h-36 w-36 rounded-full bg-white/10" />
      <div className="relative flex flex-col items-center gap-2 text-white/90">
        <Newspaper className="h-8 w-8" aria-hidden="true" />
        <span lang="hi" className="font-serif text-sm font-semibold tracking-wide">सशक्त राष्ट्र निर्माण</span>
      </div>
    </div>
  );
}

function FeaturedNews({ item, fresh, en, onOpen }) {
  return (
    <article className="group overflow-hidden rounded-2xl border border-[#F0D5B8] bg-white shadow-md transition-shadow duration-300 hover:shadow-xl hover:shadow-orange-900/10">
      <button type="button" onClick={onOpen} className="grid w-full text-left md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E8622A] focus-visible:ring-offset-2">
        <div className="relative h-52 overflow-hidden md:h-64">
          <NewsPicture item={item} />
          <div className="absolute left-4 top-4"><DateChip value={item.publishedAt} en={en} /></div>
        </div>
        <div className="flex min-w-0 flex-col p-5 md:p-6">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {item.showBadge !== false && <span className="text-xs font-bold uppercase tracking-[0.2em] text-[#E8622A]">{en ? "Latest" : "ताज़ा"}</span>}
            {fresh && <NewBadge en={en} />}
          </div>
          <h3 className="font-serif text-xl font-bold leading-snug text-[#1E0F05] transition-colors group-hover:text-[#C04A18] md:text-2xl line-clamp-2 break-words">{item.title}</h3>
          {item.summary && <p className="mt-2 text-sm leading-relaxed text-[#5C3A1E] line-clamp-3 md:text-[15px]">{item.summary}</p>}
          {item.excerpt && item.excerpt !== item.summary && (
            <p className="mt-2 hidden text-sm leading-relaxed text-[#7A5C45] line-clamp-2 md:block">{item.excerpt}</p>
          )}
          <span className="mt-auto inline-flex items-center gap-2 pt-4 text-sm font-bold text-[#E8622A]">
            {en ? "Read full story" : "पूरी ख़बर पढ़ें"} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </span>
        </div>
      </button>
    </article>
  );
}

function NewsCard({ item, fresh, en, onOpen }) {
  return (
    <article className="group h-full overflow-hidden rounded-xl border border-[#F0D5B8] bg-white shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-orange-900/10">
      <button type="button" onClick={onOpen} className="flex h-full w-full flex-col text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E8622A] focus-visible:ring-offset-2">
        <div className="relative aspect-[16/10] w-full overflow-hidden">
          <NewsPicture item={item} />
          <div className="absolute left-3 top-3"><DateChip value={item.publishedAt} en={en} /></div>
          {fresh && <div className="absolute right-3 top-3"><NewBadge en={en} /></div>}
        </div>
        <div className="flex flex-1 flex-col p-4">
          <h3 className="font-serif text-base font-bold leading-snug text-[#1E0F05] transition-colors group-hover:text-[#C04A18] line-clamp-2 break-words">{item.title}</h3>
          {item.summary && <p className="mt-1.5 text-[13px] leading-relaxed text-[#7A5C45] line-clamp-2">{item.summary}</p>}
          <span className="mt-auto inline-flex items-center gap-1.5 pt-3 text-[13px] font-bold text-[#E8622A]">
            {en ? "Read more" : "और पढ़ें"} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </span>
        </div>
      </button>
    </article>
  );
}

function NewsSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-6">
      <div className="grid animate-pulse overflow-hidden rounded-2xl border border-[#F0D5B8] bg-white md:grid-cols-[2fr_3fr]">
        <div className="h-52 bg-[#F6E6D6] md:h-64" />
        <div className="space-y-4 p-6">
          <div className="h-3 w-20 rounded bg-[#F6E6D6]" />
          <div className="h-7 w-full rounded bg-[#F6E6D6]" />
          <div className="h-7 w-2/3 rounded bg-[#F6E6D6]" />
          <div className="h-4 w-full rounded bg-[#FBF1E7]" />
          <div className="h-4 w-5/6 rounded bg-[#FBF1E7]" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map(i => (
          <div key={i} className="animate-pulse overflow-hidden rounded-xl border border-[#F0D5B8] bg-white">
            <div className="aspect-[16/10] bg-[#F6E6D6]" />
            <div className="space-y-3 p-5">
              <div className="h-5 w-full rounded bg-[#F6E6D6]" />
              <div className="h-4 w-4/5 rounded bg-[#FBF1E7]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// The whole story in a pop-up: full picture (posters are shown uncropped), date, summary,
// full text (fetched on open) and the item's link.
function NewsStoryDialog({ item, en, onClose }) {
  const [details, setDetails] = useState(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!item?.hasDetails) return;
    let cancelled = false;
    setDetails(null); setFailed(false); setLoading(true);
    (async () => {
      try {
        const res = await fetch(`${API}/api/news/${item.id}`);
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message);
        if (!cancelled) setDetails(data.data.content || "");
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [item]);

  return (
    <Dialog open={!!item} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent
        data-lenis-prevent="true"
        className={`flex max-h-[90vh] w-[calc(100%-1.5rem)] flex-col gap-0 overflow-y-auto overscroll-contain rounded-2xl border-[#F0D5B8] bg-[#FFFDF9] p-0 sm:rounded-3xl md:overflow-hidden ${item?.imageUrl ? "max-w-5xl md:h-[min(85vh,760px)] md:flex-row" : "max-w-2xl"} [&>button]:z-20 [&>button]:rounded-full [&>button]:bg-white [&>button]:p-1.5 [&>button]:text-[#5C1010] [&>button]:opacity-100 [&>button]:shadow-md`}
      >
        {item && (
          <>
            {item.imageUrl && (
              <a href={item.imageUrl} target="_blank" rel="noopener noreferrer" title={en ? "Open full-size picture" : "पूरा चित्र खोलें"}
                className="group/img relative flex flex-none items-center justify-center bg-[#2C1810] md:h-full md:w-[44%]">
                <img src={item.imageUrl} alt="" className="max-h-[45vh] w-full object-contain md:max-h-full md:h-full" />
                <span className="pointer-events-none absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-semibold text-white opacity-0 transition-opacity group-hover/img:opacity-100">
                  <ExternalLink className="h-3 w-3" aria-hidden="true" /> {en ? "Full size" : "पूरा आकार"}
                </span>
              </a>
            )}
            <div data-lenis-prevent="true" className="min-w-0 flex-1 overscroll-contain p-6 sm:p-8 md:overflow-y-auto">
              <time dateTime={item.publishedAt} className="flex items-center gap-1.5 pr-10 text-xs font-semibold uppercase tracking-wide text-[#E8622A]">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" /> {formatDate(item.publishedAt, en)}
              </time>
              <DialogTitle className="mt-2 pr-8 font-serif text-xl font-bold leading-snug text-[#1E0F05] sm:text-2xl break-words">{item.title}</DialogTitle>
              {item.summary
                ? <DialogDescription className="mt-3 rounded-xl border-l-4 border-[#E8622A] bg-[#FFF5EB] px-4 py-3 text-[15px] leading-relaxed text-[#5C3A1E]">{item.summary}</DialogDescription>
                : <DialogDescription className="sr-only">{en ? "News story" : "समाचार"}</DialogDescription>}
              {item.hasDetails && (
                <div className="mt-5 text-[15px] leading-7 text-[#2C1810] whitespace-pre-line break-words">
                  {loading ? (
                    <span className="inline-flex items-center gap-2 text-[#7A5C45]"><Loader2 className="h-4 w-4 animate-spin" /> {en ? "Loading…" : "लोड हो रहा है…"}</span>
                  ) : failed ? (
                    <span className="text-[#C04A18]">{en ? "Could not load the full story. Please try again." : "पूरी ख़बर लोड नहीं हो सकी। कृपया पुनः प्रयास करें।"}</span>
                  ) : details}
                </div>
              )}
              {item.linkUrl && (
                <div className="mt-8 border-t border-[#F0D5B8] pt-6"><NewsLink href={item.linkUrl} en={en} onNavigate={onClose} /></div>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function Events() {
  const { lang } = useLanguage();
  const en = lang === "en";
  const { user } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [events, setEvents] = useState([]);
  const [eventsLoading, setEventsLoading] = useState(true);

  const [news, setNews] = useState([]);
  const [newsPage, setNewsPage] = useState(0);
  const [newsTotalPages, setNewsTotalPages] = useState(1);
  const [newsLoading, setNewsLoading] = useState(true);
  const [newsError, setNewsError] = useState(false);
  const [openItem, setOpenItem] = useState(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = "News & Events | Sashakt Rashtra Nirman";

    const fetchEvents = async () => {
      try {
        const res = await fetch(`${API}/api/events`);
        const data = await res.json();
        if (data.success) {
          const now = Date.now();
          setEvents(
            data.data
              .filter(e => new Date(e.date).getTime() >= now)
              .sort((a, b) => new Date(a.date) - new Date(b.date))
          );
        }
      } catch (err) {
        console.error("Failed to fetch events:", err);
      } finally {
        setEventsLoading(false);
      }
    };
    fetchEvents();
  }, []);

  const loadNews = useCallback(async (page) => {
    setNewsLoading(true);
    setNewsError(false);
    try {
      const res = await fetch(`${API}/api/news/feed?page=${page}`);
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message);
      setNews(prev => {
        const seen = new Set(prev.map(n => n.id));
        return [...(page === 1 ? [] : prev), ...data.data.items.filter(n => page === 1 || !seen.has(n.id))];
      });
      setNewsPage(page);
      setNewsTotalPages(data.data.totalPages);
    } catch (err) {
      console.error("Failed to fetch news:", err);
      setNewsError(true);
    } finally {
      setNewsLoading(false);
    }
  }, []);

  useEffect(() => { loadNews(1); }, [loadNews]);

  const handleRegister = async (eventId) => {
    if (!user) {
      toast({
        variant: "destructive",
        title: en ? "Login Required" : "लॉगिन आवश्यक",
        description: en ? "Please login to register for this event." : "कृपया इस कार्यक्रम के लिए पंजीकरण करने हेतु लॉगिन करें।",
      });
      navigate("/login");
      return;
    }

    try {
      const res = await fetch(`${API}/api/events/${eventId}/register`, { method: "POST", credentials: "include" });
      let errMsg = "";
      try {
        const text = await res.text();
        try { errMsg = JSON.parse(text).message; } catch { errMsg = text; }
      } catch (err) {
        console.error("Failed to read response body:", err);
      }

      if (res.ok) {
        toast({
          title: en ? "Registration Success!" : "पंजीकरण सफल!",
          description: en ? "Successfully registered for this event." : "सफलतापूर्वक इस कार्यक्रम के लिए पंजीकृत।",
        });
      } else {
        toast({
          variant: "destructive",
          title: en ? "Registration Failed" : "पंजीकरण विफल",
          description: errMsg || (en ? "Failed to register" : "पंजीकरण विफल"),
        });
      }
    } catch (err) {
      console.error(err);
      toast({ variant: "destructive", title: en ? "Error" : "त्रुटि", description: en ? "An error occurred" : "एक त्रुटि हुई" });
    }
  };

  const jumpLinks = [
    { href: "#news", icon: Newspaper, label: en ? "News" : "समाचार" },
    { href: "#upcoming-events", icon: Calendar, label: en ? "Upcoming Events" : "आगामी कार्यक्रम" },
  ];

  return (
    <div className="bg-[#FDF5EC] min-h-screen">

      {/* ── Banner ─────────────────────────────────────────────────── */}
      <section className="relative bg-[#FFF5EB] pt-[120px] pb-10 text-center px-6 overflow-hidden">
        <div
          className="absolute inset-0 bg-cover bg-center bg-no-repeat opacity-[0.32]"
          style={{ backgroundImage: "url('/plain-hero-bg.svg')" }}
        />
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: "easeOut" }}
          className="relative max-w-4xl mx-auto z-10"
        >
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#E8622A]/15 border border-[#E8622A]/30 mb-6">
            <Newspaper className="w-4 h-4 text-[#E8622A]" />
            <span className="text-[#E8622A] text-sm font-medium tracking-wide uppercase">
              {en ? "News & Events" : "समाचार एवं कार्यक्रम"}
            </span>
          </div>
          <h1 className="text-3xl md:text-5xl font-bold text-[#5C1010] font-serif leading-tight drop-shadow-sm">
            {en ? (
              <>Stay Informed, <span className="text-[#E8622A]">Get Involved</span></>
            ) : (
              <>जानें, जुड़ें और <span className="text-[#E8622A]">भाग लें</span></>
            )}
          </h1>
          <p className="text-[#7A5C45] mt-6 text-lg max-w-2xl mx-auto font-normal leading-relaxed">
            {en
              ? "Catch up on the latest from Sashakt Rashtra Nirman across the country, and join our upcoming rallies, summits and community programmes."
              : "देशभर में सशक्त राष्ट्र निर्माण की ताज़ा गतिविधियों से अवगत रहें और हमारी आगामी रैलियों, सम्मेलनों एवं सामुदायिक कार्यक्रमों से जुड़ें।"}
          </p>
          <nav aria-label={en ? "On this page" : "इस पृष्ठ पर"} className="mt-8 flex flex-wrap justify-center gap-3">
            {jumpLinks.map(({ href, icon: Icon, label }) => (
              <a key={href} href={href}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-white border border-[#F0D5B8] text-[#5C1010] font-semibold text-sm shadow-sm hover:border-[#E8622A] hover:text-[#E8622A] transition-colors">
                <Icon className="w-4 h-4" /> {label}
              </a>
            ))}
          </nav>
        </motion.div>
      </section>

      {/* ── News ───────────────────────────────────────────────────── */}
      <section id="news" className="py-20 px-6 scroll-mt-24">
        <div className="max-w-6xl mx-auto">
          <FadeSection>
            <SectionHeader hindi="समाचार" english="Latest News" />
          </FadeSection>

          <div className="mt-12">
            {newsError && news.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-[#E8622A]/40 bg-white/60 px-6 py-14 text-center text-[#7A5C45]">
                <p>{en ? "Could not load the news right now." : "अभी समाचार लोड नहीं हो सके।"}</p>
                <button type="button" onClick={() => loadNews(1)}
                  className="mt-4 px-6 py-2 rounded-full border border-[#E8622A] text-[#E8622A] font-semibold text-sm hover:bg-[#E8622A] hover:text-white transition-colors">
                  {en ? "Try again" : "पुनः प्रयास करें"}
                </button>
              </div>
            ) : newsLoading && news.length === 0 ? (
              <>
                <span className="sr-only" role="status">{en ? "Loading news" : "समाचार लोड हो रहे हैं"}</span>
                <NewsSkeleton />
              </>
            ) : news.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-[#E8622A]/40 bg-white/60 px-6 py-14 text-center text-[#7A5C45]">
                <Newspaper className="mx-auto mb-3 h-8 w-8 text-[#E8622A]/60" aria-hidden="true" />
                {en ? "No news yet." : "अभी कोई समाचार नहीं है।"}
              </div>
            ) : (
              <>
                <FeaturedNews item={news[0]} fresh={isFresh(news[0], 0)} en={en} onOpen={() => setOpenItem(news[0])} />
                {news.length > 1 && (
                  <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                    {news.slice(1).map((item, i) => (
                      <NewsCard key={item.id} item={item} fresh={isFresh(item, i + 1)} en={en} onOpen={() => setOpenItem(item)} />
                    ))}
                  </div>
                )}
                {newsPage < newsTotalPages && (
                  <div className="mt-12 text-center">
                    {newsError && (
                      <p className="mb-3 text-sm text-[#C04A18]">{en ? "Could not load more news. Please try again." : "और समाचार लोड नहीं हो सके। कृपया पुनः प्रयास करें।"}</p>
                    )}
                    <button type="button" onClick={() => loadNews(newsPage + 1)} disabled={newsLoading}
                      className="inline-flex items-center gap-2 px-8 py-3 rounded-full bg-gradient-to-r from-[#E8622A] to-[#C04A18] text-white font-semibold shadow-lg shadow-orange-900/20 hover:-translate-y-0.5 transition-transform disabled:opacity-60 disabled:hover:translate-y-0">
                      {newsLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                      {en ? "Load older news" : "पुराने समाचार देखें"}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        <NewsStoryDialog item={openItem} en={en} onClose={() => setOpenItem(null)} />
      </section>

      {/* ── Upcoming Events ────────────────────────────────────────── */}
      <section id="upcoming-events" className="py-20 px-6 bg-[#FFF9F2] border-t border-[#E8622A]/20 scroll-mt-24">
        <div className="max-w-6xl mx-auto">
          <FadeSection>
            <SectionHeader hindi="आगामी कार्यक्रम" english="Upcoming Events" />
          </FadeSection>

          <div className="mt-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {eventsLoading ? (
              <div className="col-span-full flex justify-center py-10 text-[#7A5C45]">
                <Loader2 className="w-6 h-6 animate-spin" aria-label={en ? "Loading events" : "कार्यक्रम लोड हो रहे हैं"} />
              </div>
            ) : events.length === 0 ? (
              <div className="col-span-full text-center py-10 text-[#7A5C45]">
                {en ? "No upcoming events right now. Check back soon!" : "अभी कोई आगामी कार्यक्रम नहीं है। कृपया जल्द ही फिर देखें!"}
              </div>
            ) : (
              events.map((event, i) => (
                <FadeSection key={event.id} delay={i * 150} className="h-full">
                  <div className="bg-white rounded-2xl overflow-hidden shadow-md hover:shadow-xl hover:shadow-orange-900/10 border border-[#F0D5B8] transition-all duration-300 group h-full flex flex-col">
                    <div className="relative h-56 overflow-hidden">
                      <img
                        src={event.imageUrl || "/event_rally_thumb_1779205461756.png"}
                        alt={event.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700 ease-out"
                      />
                      <div className="absolute top-4 right-4 bg-white/90 backdrop-blur-sm px-3 py-1.5 rounded-lg shadow-sm border border-white flex flex-col items-center">
                        <span className="text-[#E8622A] font-bold text-lg leading-none">{new Date(event.date).getDate()}</span>
                        <span className="text-[#5C1010] text-xs font-semibold uppercase">{new Date(event.date).toLocaleString(en ? "en-IN" : "hi-IN", { month: "short" })}</span>
                      </div>
                    </div>

                    <div className="p-6 flex-1 flex flex-col">
                      <div className="flex items-center gap-4 mb-3 text-xs font-semibold text-[#7A5C45]">
                        <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5 text-[#E8622A]" /> {event.location}</span>
                        <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5 text-[#E8622A]" /> {new Date(event.date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                      </div>
                      <h3 className="text-xl font-bold text-[#1E0F05] font-serif mb-1 group-hover:text-[#E8622A] transition-colors">
                        {event.title}
                      </h3>
                      <p className="text-[#7A5C45] text-sm leading-relaxed mb-6 flex-1">
                        {event.description}
                      </p>
                      <div className="mt-auto pt-4 border-t border-[#F0D5B8] flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-sm font-medium text-[#5C1010]">
                          <Users className="w-4 h-4 text-[#E8622A]" />
                          {event.capacity || (en ? "Unlimited" : "असीमित")} {en ? "Expected" : "अपेक्षित"}
                        </div>
                        <button
                          onClick={() => handleRegister(event.id)}
                          className="flex items-center gap-1 text-[#E8622A] font-semibold text-sm hover:text-[#C04A18] transition-colors"
                        >
                          {en ? "Register" : "पंजीकरण करें"} <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                        </button>
                      </div>
                    </div>
                  </div>
                </FadeSection>
              ))
            )}
          </div>
        </div>
      </section>

      {/* ── Call to Action ─────────────────────────────────────────── */}
      <section className="py-20 px-6 bg-[#FDF5EC] border-t border-[#E8622A]/20">
        <div className="max-w-4xl mx-auto text-center">
          <FadeSection>
            <h2 className="text-3xl font-bold text-[#5C1010] font-serif mb-4">
              {en ? "Want to Host a Local Event?" : "क्या आप स्थानीय कार्यक्रम आयोजित करना चाहते हैं?"}
            </h2>
            <p className="text-[#7A5C45] mb-8 max-w-2xl mx-auto">
              {en ? "Empower your local community by organizing a town hall, rally, or discussion group under the Sashakt Rashtra Nirman banner. We provide the resources, you provide the passion." : "सशक्त राष्ट्र निर्माण के बैनर तले टाउन हॉल, रैली या चर्चा समूह का आयोजन करके अपने स्थानीय समुदाय को सशक्त बनाएं। हम संसाधन प्रदान करते हैं, आप जुनून प्रदान करें।"}
            </p>
            <button className="px-8 py-3 rounded-full bg-gradient-to-r from-[#E8622A] to-[#C04A18] text-white font-semibold shadow-lg shadow-orange-900/20 hover:-translate-y-1 transition-transform">
              {en ? "Become an Organizer" : "आयोजक बनें"}
            </button>
          </FadeSection>
        </div>
      </section>

    </div>
  );
}
