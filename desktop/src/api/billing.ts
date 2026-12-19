import { api } from './axios';

export interface SubscriptionInfo {
  plan: {
    code: string;
    name: string;
    description: string | null;
    price: { amount: number; currency: string; interval: string } | null;
    features: Record<string, boolean>;
    limits: Record<string, number>;
  };
  status: string;
  periodStart: string | null;
  periodEnd: string | null;
  autoRenew: boolean;
  subscriptionCurrency: string;
  history: Array<{
    _id: string;
    plan: string;
    cycle: string;
    status: string;
    amountMinor: number;
    currency: string;
    periodStart: string | null;
    periodEnd: string | null;
    createdAt: string;
  }>;
}

export interface BillingPayment {
  _id: string;
  amount: number;
  amountMinor: number;
  currency: string;
  method: string;
  status: string;
  reference: string | null;
  purpose: string;
  createdAt: string;
  completedAt: string | null;
}

export interface RenewalStkResponse {
  checkoutRequestId: string;
  message: string;
  amount: number;
  currency: string;
}

export interface RenewalStkStatus {
  status: 'pending' | 'success' | 'failed';
  amount: number;
  currency: string;
  receipt: string | null;
}

export const billingApi = {
  subscription: () =>
    api
      .get<{ data: SubscriptionInfo }>('/client/billing/subscription')
      .then((r) => r.data.data),

  payments: () =>
    api
      .get<{ data: BillingPayment[] }>('/client/billing/payments')
      .then((r) => r.data.data),

  startRenewal: (phone: string) =>
    api
      .post<{ data: RenewalStkResponse }>('/client/billing/renew/stk', { phone })
      .then((r) => r.data.data),

  renewalStatus: (checkoutRequestId: string) =>
    api
      .get<{ data: RenewalStkStatus }>(
        `/client/billing/renew/stk/${encodeURIComponent(checkoutRequestId)}`
      )
      .then((r) => r.data.data),
};