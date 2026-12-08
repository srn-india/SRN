import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Donate from '../pages/Donate';

// A visitor who is not logged in (and so has no profile photo) must be able to donate by UPI or
// bank transfer. Before the fix the submit button silently did nothing for them.
vi.mock('../context/LanguageContext', () => ({ useLanguage: () => ({ lang: 'en' }) }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: null, API_BASE: 'http://localhost:4000' }) }));
vi.mock('browser-image-compression', () => ({ default: async file => file }));

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('fetch', vi.fn(async url => ({ ok: true, json: async () => String(url).includes('upload-screenshot') ? { data: { url: 'https://example.com/proof.png' } } : { success: true } })));
  URL.createObjectURL = vi.fn(() => 'blob:proof');
  vi.spyOn(window, 'alert').mockImplementation(() => {});
});

it.each(['UPI', 'Bank'])('a guest can submit a ₹51,000 %s donation', async method => {
  const user = userEvent.setup();
  const { container } = render(<MemoryRouter><Donate /></MemoryRouter>);
  await user.click(screen.getByRole('button', { name: '₹51,000' }));
  await user.type(screen.getByPlaceholderText('Rajesh'), 'Guest');
  await user.type(screen.getByPlaceholderText('Sharma'), 'Donor');
  await user.type(screen.getByPlaceholderText('9876543210'), '9876500001');
  await user.type(screen.getByPlaceholderText('rajesh@example.com'), 'guest.donor@example.com');
  await user.selectOptions(container.querySelector('select'), 'Uttar Pradesh');
  await user.type(screen.getByPlaceholderText('New Delhi'), 'Noida');
  if (method === 'Bank') await user.click(screen.getByRole('button', { name: 'Bank', exact: true }));
  await user.type(await screen.findByPlaceholderText(method === 'Bank' ? 'e.g. CBINR52024123456' : '12-digit UTR (e.g. 426812345678)'), '426812345678');
  await user.upload(container.querySelector('input[type="file"]'), new File(['proof'], 'proof.png', { type: 'image/png' }));
  await screen.findByAltText('Screenshot preview');

  fireEvent.submit(container.querySelector('form'));

  await waitFor(() => expect(fetch.mock.calls.some(([url]) => url.endsWith('/api/manual-payments/submit'))).toBe(true));
  const [, options] = fetch.mock.calls.find(([url]) => url.endsWith('/api/manual-payments/submit'));
  expect(options.headers.Authorization).toBeUndefined();
  expect(JSON.parse(options.body)).toMatchObject({ amount: 51000, type: 'DONATION', email: 'guest.donor@example.com', firstName: 'Guest', lastName: 'Donor', phone: '9876500001', state: 'Uttar Pradesh', district: 'Noida', screenshot: 'https://example.com/proof.png' });
  expect(window.alert).not.toHaveBeenCalled();
});
