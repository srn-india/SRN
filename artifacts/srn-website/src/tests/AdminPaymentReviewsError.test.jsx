import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminDashboard from '../pages/AdminDashboard';

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'admin', role: 'ADMIN', firstName: 'Admin', email: 'admin@example.com' }, API_BASE: 'http://localhost:4000', logout: vi.fn() }) }));

const pending = { id: 'mp-1', userId: 'u-1', type: 'MEMBERSHIP', status: 'PENDING', amount: 101, utrNumber: 'UTR101', purpose: '[ACTIVE MEMBERSHIP] Test', createdAt: new Date().toISOString(), user: { id: 'u-1', firstName: 'Pending', lastName: 'Applicant', email: 'applicant@example.com' } };
let reviewsFail;

beforeEach(() => {
  reviewsFail = true;
  vi.stubGlobal('localStorage', { getItem: () => 'test-token' });
  vi.stubGlobal('fetch', vi.fn(async url => {
    if (String(url).includes('/manual-payments/admin/all') && reviewsFail) {
      return { ok: false, status: 500, json: async () => ({ success: false, message: 'The column `ManualPayment.referrerName` does not exist in the current database.' }) };
    }
    return { ok: true, status: 200, json: async () => ({ data: String(url).includes('/manual-payments/admin/all') ? [pending] : {} }) };
  }));
});

it('shows a load failure instead of an empty Payment Reviews queue, and recovers on retry', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter><AdminDashboard /></MemoryRouter>);
  await user.click(screen.getByRole('button', { name: 'Payment Reviews' }));

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Could not load payments');
  expect(alert).toHaveTextContent('referrerName');
  expect(screen.queryByText(/No pending manual payments/i)).not.toBeInTheDocument();

  reviewsFail = false;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('UTR101')).toBeInTheDocument();
  expect(screen.queryByText('Could not load payments', { exact: false })).not.toBeInTheDocument();
});
