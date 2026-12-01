import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { X } from "lucide-react";
import { useLanguage } from "../context/LanguageContext";

export const SPEED_PX_PER_S = 60;   // reading pace of the running text
export const MIN_LOOP_S = 18;       // never faster than this for one full pass
export const CLOSED_KEY = "srn_news_band_closed";

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const KEYFRAMES = "@keyframes srn-news-ticker{from{transform:translate3d(0,0,0)}to{transform:translate3d(-50%,0,0)}}";

function NewsLink({ href, className, children, hidden }) {
  const tab = hidden ? { tabIndex: -1 } : {};
  if (!href) return <span className={className}>{children}</span>;
  if (href.startsWith("/")) return <Link to={href} className={className} {...tab}>{children}</Link>;
  return <a href={href} target="_blank" rel="noopener noreferrer" className={className} {...tab}>{children}</a>;
}

function Items({ items, en, hidden }) {
  return (
    <ul aria-hidden={hidden || undefined} className="flex flex-none items-center">
      {items.map(item => {
        return (
          <li key={item.id} className="flex flex-none items-center gap-2.5 whitespace-nowrap pr-10">
            <span aria-hidden="true" className="h-1.5 w-1.5 rotate-45 bg-[#E8622A]" />
            {item.isNew && (
              <span className="rounded-full bg-[#E8622A] px-2 py-0.5 text-[11px] font-bold text-white">{en ? "New" : "नया"}</span>
            )}
            <NewsLink
              href={item.linkUrl}
              hidden={hidden}
              className={`font-serif font-semibold text-[#5C1010] text-[15px] md:text-lg ${item.linkUrl ? "underline decoration-[#E8622A]/40 underline-offset-4 hover:decoration-[#E8622A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E8622A] rounded" : ""}`}
            >
              {item.title}
            </NewsLink>
            {item.summary && <span className="text-sm text-[#7A5C45]">{item.summary}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * "ताज़ा ख़बर" running news ticker fixed to the bottom of the home page. Up to five
 * admin-published items scroll continuously from right to left; the server marks which
 * ones carry the "New" badge. It pauses while the pointer or keyboard focus is on it so
 * links can be used, and can be hidden for the visit (the required way to stop moving text).
 * Rendered into document.body because the page-transition wrapper keeps a CSS transform.
 */
export default function NewsBand() {
  const { lang } = useLanguage();
  const en = lang === "en";
  const [items, setItems] = useState([]);
  const [closed, setClosed] = useState(false);
  const [holding, setHolding] = useState(false);
  const [loopSeconds, setLoopSeconds] = useState(MIN_LOOP_S);
  const [reduceMotion] = useState(prefersReducedMotion);
  const bandRef = useRef(null);
  const copyRef = useRef(null);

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

  // Reserve space at the bottom of the page so the band never covers the footer,
  // and size the loop so the text always runs at the same reading speed.
  useLayoutEffect(() => {
    if (!visible || !bandRef.current) return undefined;
    const measure = () => {
      document.body.style.paddingBottom = `${bandRef.current?.offsetHeight || 0}px`;
      const width = copyRef.current?.offsetWidth || 0;
      setLoopSeconds(Math.max(MIN_LOOP_S, Math.round(width / SPEED_PX_PER_S)));
    };
    measure();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(bandRef.current);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); document.body.style.paddingBottom = ""; };
  }, [visible, items, lang]);

  const close = () => {
    try { sessionStorage.setItem(CLOSED_KEY, items[0].id); } catch { /* storage unavailable */ }
    setClosed(true);
  };

  if (!visible) return null;

  return createPortal(
    <section
      ref={bandRef}
      aria-label={en ? "Latest news" : "ताज़ा ख़बर"}
      className="fixed inset-x-0 bottom-0 z-30 flex items-stretch h-12 md:h-[58px] bg-[#FFF9F2] text-[#1E0F05] border-t border-[#F0D5B8] shadow-[0_-10px_30px_rgba(30,15,5,0.18)] pb-[env(safe-area-inset-bottom)] box-content"
    >
      <style>{KEYFRAMES}</style>
      <div
        lang="hi"
        className="relative z-10 flex flex-none items-center gap-2 whitespace-nowrap pl-3 pr-5 md:pl-6 md:pr-8 bg-gradient-to-r from-[#C04A18] to-[#E8622A] text-white font-serif text-[15px] md:text-xl font-semibold [clip-path:polygon(0_0,100%_0,calc(100%-12px)_100%,0_100%)]"
      >
        <span aria-hidden="true" className="w-2 h-2 rounded-full bg-white ring-4 ring-white/30" />
        ताज़ा ख़बर
      </div>

      <div
        data-testid="news-ticker"
        onMouseEnter={() => setHolding(true)}
        onMouseLeave={() => setHolding(false)}
        onFocus={() => setHolding(true)}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setHolding(false); }}
        className={`relative min-w-0 flex-1 flex items-center ${reduceMotion ? "overflow-x-auto" : "overflow-hidden"} [mask-image:linear-gradient(90deg,transparent,#000_24px,#000_calc(100%-24px),transparent)]`}
      >
        {reduceMotion ? (
          <div className="flex pl-4"><Items items={items} en={en} /></div>
        ) : (
          <div
            data-testid="news-track"
            className="flex w-max pl-4"
            style={{ animation: `srn-news-ticker ${loopSeconds}s linear infinite`, animationPlayState: holding ? "paused" : "running" }}
          >
            <div ref={copyRef} className="flex flex-none min-w-[100vw]"><Items items={items} en={en} /></div>
            <div className="flex flex-none min-w-[100vw]"><Items items={items} en={en} hidden /></div>
          </div>
        )}
      </div>

      <div className="flex flex-none items-center pl-1 pr-2 md:pr-4">
        <button
          type="button"
          onClick={close}
          aria-label={en ? "Hide news" : "ख़बरें छिपाएँ"}
          className="grid place-items-center w-9 h-9 rounded-full text-[#2C1810] hover:bg-[#F0D5B8]/60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E8622A] transition-colors"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </section>,
    document.body,
  );
}
