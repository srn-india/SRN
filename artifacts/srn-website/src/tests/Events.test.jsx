import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import Events from '../pages/Events';
import * as LanguageContext from '../context/LanguageContext';
import * as AuthContext from '../context/AuthContext';

vi.mock('../context/LanguageContext', () => ({ useLanguage: vi.fn() }));
vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, initial, animate, transition, ...props }) => <div {...props}>{children}</div>,
  },
}));

vi.mock('../hooks/useFadeIn', () => ({ useFadeIn: () => ({ current: null }) }));

const DAY = 24 * 60 * 60 * 1000;
const inDays = n => new Date(Date.now() + n * DAY).toISOString();

const EVENTS = [
  { id: 'e2', title: 'Leadership Summit', description: 'Summit for new leaders.', location: 'Mumbai Convention Centre', date: inDays(20), imageUrl: '', capacity: '1000' },
  { id: 'e1', title: 'National Youth Rally', description: 'A rally to empower the youth.', location: 'New Delhi, India', date: inDays(5), imageUrl: '', capacity: '5000+' },
  { id: 'e0', title: 'Old Policy Discussion', description: 'Already happened.', location: 'Virtual', date: inDays(-3), imageUrl: '', capacity: '200' },
];

const news = (n, extra = {}) => ({ id: `n${n}`, title: `News headline ${n}`, summary: `Summary ${n}`, excerpt: null, hasDetails: false, imageUrl: null, linkUrl: null, publishedAt: inDays(-n), ...extra });

let feedPages;
let calls;

const setup = () => {
  calls = [];
  global.fetch = vi.fn(async url => {
    const u = String(url);
    calls.push(u);
    if (u.endsWith('/api/events')) return { ok: true, json: async () => ({ success: true, data: EVENTS }) };
    const feed = u.match(/\/api\/news\/feed\?page=(\d+)/);
    if (feed) {
      const page = Number(feed[1]);
      return { ok: true, json: async () => ({ success: true, data: { items: feedPages[page - 1], page, pageSize: 12, total: feedPages.flat().length, totalPages: feedPages.length } }) };
    }
    const one = u.match(/\/api\/news\/([^/?]+)$/);
    if (one) return { ok: true, json: async () => ({ success: true, data: { id: one[1], content: `Full story of ${one[1]}` } }) };
    return { ok: false, json: async () => ({ success: false, message: 'Not found' }) };
  });
};

const renderPage = () => render(<BrowserRouter><Events /></BrowserRouter>);

describe('News & Events page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(LanguageContext.useLanguage).mockReturnValue({ lang: 'en' });
    vi.mocked(AuthContext.useAuth).mockReturnValue({ user: null });
    window.scrollTo = vi.fn();
    feedPages = [[news(1), news(2)]];
    setup();
  });

  it('shows the News & Events banner with links to both sections', () => {
    renderPage();
    expect(screen.getByText('News & Events')).toBeInTheDocument();
    expect(screen.getByText(/Stay Informed,/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Upcoming Events/ })).toHaveAttribute('href', '#upcoming-events');
    expect(screen.getByRole('link', { name: /News/ })).toHaveAttribute('href', '#news');
  });

  it('lists only upcoming events, soonest first', async () => {
    renderPage();
    const rally = await screen.findByText('National Youth Rally');
    const summit = screen.getByText('Leadership Summit');
    expect(rally.compareDocumentPosition(summit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText('Old Policy Discussion')).not.toBeInTheDocument();
  });

  it('features the latest story and lists the rest as cards', async () => {
    feedPages = [[news(1, { imageUrl: 'https://cdn.example.com/a.jpg' }), news(2), news(3)]];
    renderPage();
    const featured = (await screen.findByText('News headline 1')).closest('article');
    expect(within(featured).getByText('Latest')).toBeInTheDocument();
    expect(within(featured).getByText('Summary 1')).toBeInTheDocument();
    expect(featured.querySelector('img')).toHaveAttribute('src', 'https://cdn.example.com/a.jpg');
    expect(within(featured).getByText('New')).toBeInTheDocument(); // newest two items, under 60 days old
    const second = screen.getByText('News headline 2').closest('article');
    expect(within(second).getByText('New')).toBeInTheDocument();
    const third = screen.getByText('News headline 3').closest('article');
    expect(within(third).queryByText('New')).not.toBeInTheDocument();
    expect(third.querySelector('img')).toBeNull(); // branded panel instead of a picture
  });

  it('shows no Latest or New badge on items whose badge is switched off', async () => {
    feedPages = [[news(1, { showBadge: false }), news(2, { showBadge: false }), news(3)]];
    renderPage();
    const featured = (await screen.findByText('News headline 1')).closest('article');
    expect(within(featured).queryByText('Latest')).not.toBeInTheDocument();
    expect(within(featured).queryByText('New')).not.toBeInTheDocument();
    expect(within(screen.getByText('News headline 2').closest('article')).queryByText('New')).not.toBeInTheDocument();
    expect(within(screen.getByText('News headline 3').closest('article')).queryByText('New')).not.toBeInTheDocument();
  });

  it('opens the full story with its link in a pop-up', async () => {
    feedPages = [[news(1, { hasDetails: true, excerpt: 'Start of the story…', linkUrl: 'https://example.com/post' }), news(2, { linkUrl: '/media' })]];
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /News headline 1/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'News headline 1' })).toBeInTheDocument();
    expect(await within(dialog).findByText('Full story of n1')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: /Open link/ })).toHaveAttribute('href', 'https://example.com/post');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /News headline 2/ }));
    const second = await screen.findByRole('dialog');
    expect(within(second).getByRole('link', { name: /View page/ })).toHaveAttribute('href', '/media');
    expect(calls.filter(u => /\/api\/news\/n2$/.test(u))).toHaveLength(0); // no full story to fetch
  });

  it('loads older news page by page', async () => {
    feedPages = [[news(1)], [news(2)]];
    renderPage();
    await screen.findByText('News headline 1');
    fireEvent.click(screen.getByRole('button', { name: /Load older news/ }));
    expect(await screen.findByText('News headline 2')).toBeInTheDocument();
    expect(screen.getByText('News headline 1')).toBeInTheDocument();
    expect(calls).toContain(`${import.meta.env.VITE_API_URL}/api/news/feed?page=2`);
    expect(screen.queryByRole('button', { name: /Load older news/ })).not.toBeInTheDocument();
  });

  it('offers a retry when the news cannot be loaded', async () => {
    global.fetch = vi.fn(async url => (String(url).endsWith('/api/events')
      ? { ok: true, json: async () => ({ success: true, data: [] }) }
      : { ok: false, json: async () => ({ success: false, message: 'Server error' }) }));
    renderPage();
    expect(await screen.findByText('Could not load the news right now.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('renders in Hindi when the language is hi', async () => {
    vi.mocked(LanguageContext.useLanguage).mockReturnValue({ lang: 'hi' });
    renderPage();
    expect(screen.getByText('समाचार एवं कार्यक्रम')).toBeInTheDocument();
    expect(screen.getAllByText('आगामी कार्यक्रम')[0]).toBeInTheDocument();
    expect(await screen.findByText('News headline 1')).toBeInTheDocument();
  });

  it('keeps the call to action', () => {
    renderPage();
    expect(screen.getByText('Want to Host a Local Event?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Become an Organizer/i })).toBeInTheDocument();
  });
});
