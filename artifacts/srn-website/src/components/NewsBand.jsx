import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, Pause, Play, X } from "lucide-react";
import { useLanguage } from "../context/LanguageContext";

export const ROTATE_MS = 6000;
export const CLOSED_KEY = "srn_news_band_closed";

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function NewsLink({ href, className, children }) {
  if (!href) return <span className={className}>{children}</span>;
  if (href.startsWith("/")) return <Link to={href} className={className}>{children}</Link>;
  return <a href={href} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>;
}

/**
 * "ताज़ा ख़बर" news band fixed to the bottom of the home page. Shows up to five admin-published
 * items one at a time; the server marks which ones carry the "New" badge.
 * Rendered into document.body because the page-transition wrapper keeps a CSS transform,
 * which would otherwise pin a fixed element to the page instead of the screen.
 */
export default function NewsBand() {
  const { lang } = useLanguage();
  const en = lang === "en";
  const [items, setItems] = useState([]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);   // pressed the pause button
  const [holding, setHolding] = useState(false); // pointer or keyboard focus is on the band
  const [closed, setClosed] = useState(false);
  const [announce, setAnnounce] = useState(false); // only announce changes the visitor asked for
  const [reduceMotion] = useState(prefersReducedMotion);
  const bandRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`${import.meta.env.VITE_API_URL}/api/news`)
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(data => {
        if (cancelled) return;
        const list = (Array.isArray(data?.data) ? data.data : []).filter(n => n && n.id && n.title).slice(0, 5);
        let wasClosed = false;
        try { wasClosed = list.length > 0 && sessionStorage.getItem(CLOSED_KEY) === list[0].id; } catch { /* storage unavailable */ }
        setClosed(wasClosed);
        setItems(list);
      })
      .catch(() => { if (!cancelled) setItems([]); });
    return () => { cancelled = true; };
  }, []);

  const visible = items.length > 0 && !closed;
  const rotating = visible && items.length > 1 && !paused && !holding && !reduceMotion;

  // Advance one item at a time; skip ticks while the tab is in the background.
  useEffect(() => {
    if (!rotating) return undefined;
    const id = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      setAnnounce(false);
      setIndex(i => (i + 1) % items.length);
    }, ROTATE_MS);
    return () => clearInterval(id);
  }, [rotating, items.length]);

  // Reserve space at the bottom of the page so the band never covers the footer.
  useLayoutEffect(() => {
    if (!visible || !bandRef.current) return undefined;
    const apply = () => { document.body.style.paddingBottom = `${bandRef.current?.offsetHeight || 0}px`; };
    apply();
    // The band's height changes with the headline (one or two lines on phones), not only on resize.
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(apply) : null;
    observer?.observe(bandRef.current);
    window.addEventListener("resize", apply);
    return () => { observer?.disconnect(); window.removeEventListener("resize", apply); document.body.style.paddingBottom = ""; };
  }, [visible]);

  const go = useCallback(step => {
    setAnnounce(true);
    setIndex(i => (i + step + items.length) % items.length);
  }, [items.length]);

  const close = () => {
    try { sessionStorage.setItem(CLOSED_KEY, items[0].id); } catch { /* storage unavailable */ }
    setClosed(true);
  };

  if (!visible) return null;
  const item = items[Math.min(index, items.length - 1)];
  const locale = en ? "en-IN" : "hi-IN";
  const date = new Date(item.publishedAt);
  const btn = "grid place-items-center w-9 h-9 rounded-full text-[#2C1810] hover:bg-[#F0D5B8]/60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E8622A] transition-colors";

  return createPortal(
    <section
      ref={bandRef}
      aria-label={en ? "Latest news" : "ताज़ा ख़बर"}
      aria-roledescription={en ? "news ticker" : "समाचार पट्टी"}
      onMouseEnter={() => setHolding(true)}
      onMouseLeave={() => setHolding(false)}
      onFocus={() => setHolding(true)}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setHolding(false); }}
      className="fixed inset-x-0 bottom-0 z-30 flex flex-wrap md:flex-nowrap items-stretch bg-[#FFF9F2] text-[#1E0F05] border-t border-[#F0D5B8] shadow-[0_-10px_30px_rgba(30,15,5,0.18)] pb-[env(safe-area-inset-bottom)]"
    >
      <div
        lang="hi"
        className="flex flex-none items-center gap-2 whitespace-nowrap pl-4 pr-6 md:pl-6 md:pr-8 py-2 md:py-0 bg-gradient-to-r from-[#C04A18] to-[#E8622A] text-white font-serif text-base md:text-xl font-semibold [clip-path:polygon(0_0,100%_0,calc(100%-14px)_100%,0_100%)]"
      >
        <span aria-hidden="true" className="w-2 h-2 rounded-full bg-white ring-4 ring-white/30" />
        ताज़ा ख़बर
      </div>

      <div
        aria-live={announce ? "polite" : "off"}
        className="order-3 md:order-none basis-full md:basis-auto flex-1 min-w-0 flex items-center px-4 md:px-5 py-2.5 md:py-0 md:h-[58px]"
      >
        <div key={item.id} className="flex items-center gap-2.5 md:gap-3.5 min-w-0 w-full motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 duration-300">
          <time dateTime={date.toISOString()} className="flex-none font-serif font-semibold text-[#5C1010] text-sm md:text-[17px] md:pr-3.5 md:border-r-2 md:border-[#F0D5B8]">
            {date.toLocaleDateString(locale, { day: "numeric", month: "short" })}
          </time>
          {item.isNew && (
            <span className="flex-none rounded-full bg-[#E8622A] px-2 py-0.5 text-[11px] font-bold text-white">
              {en ? "New" : "नया"}
            </span>
          )}
          <NewsLink
            href={item.linkUrl}
            className={`min-w-0 font-serif font-semibold text-[#5C1010] text-[15px] md:text-lg leading-snug line-clamp-2 md:line-clamp-1 ${item.linkUrl ? "underline decoration-[#E8622A]/40 underline-offset-4 hover:decoration-[#E8622A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E8622A] rounded" : ""}`}
          >
            {item.title}
          </NewsLink>
          {item.summary && (
            <span className="hidden lg:block min-w-0 flex-1 truncate text-sm text-[#7A5C45]">{item.summary}</span>
          )}
        </div>
      </div>

      <div className="ml-auto flex flex-none items-center gap-0.5 pr-2 md:pr-4">
        {items.length > 1 && (
          <>
            <button type="button" onClick={() => go(-1)} className={btn} aria-label={en ? "Previous news" : "पिछली ख़बर"}>
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            {!reduceMotion && (
              <button type="button" onClick={() => setPaused(p => !p)} aria-pressed={paused} className={btn} aria-label={en ? (paused ? "Resume news" : "Pause news") : (paused ? "ख़बरें फिर चलाएँ" : "ख़बरें रोकें")}>
                {paused ? <Play className="w-4 h-4" aria-hidden="true" /> : <Pause className="w-4 h-4" aria-hidden="true" />}
              </button>
            )}
            <span className="px-1 whitespace-nowrap text-xs font-semibold tabular-nums text-[#7A5C45]">
              <span className="sr-only">{en ? "News " : "ख़बर "}</span>{index + 1} / {items.length}
            </span>
            <button type="button" onClick={() => go(1)} className={btn} aria-label={en ? "Next news" : "अगली ख़बर"}>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </>
        )}
        <button type="button" onClick={close} className={btn} aria-label={en ? "Hide news" : "ख़बरें छिपाएँ"}>
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </section>,
    document.body,
  );
}
