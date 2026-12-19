import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CreditCard, LogOut, Phone } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { billingApi, type SubscriptionInfo } from '@/api/billing';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Spinner } from '@/components/ui/Spinner';
import { useAuth } from '@/hooks/useAuth';
import { formatMoney } from '@/utils/currency';
import { formatDate } from '@/utils/format';
import type { NormalizedError } from '@/types/api';

const POLL_INTERVAL_MS = 3000;
const POLL_TIMEOUT_MS = 90000;

export default function Renew() {
  const navigate = useNavigate();
  const { user, scope, loading, isAuthenticated, logout } = useAuth();
  const [subscription, setSubscription] = useState<SubscriptionInfo | null>(null);
  const [phone, setPhone] = useState(user?.phone || '');
  const [checkoutRequestId, setCheckoutRequestId] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [paid, setPaid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pollStartedAt = useRef<number | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!isAuthenticated) {
      navigate('/login', { replace: true });
      return;
    }
    if (scope === 'active') {
      navigate('/app', { replace: true });
      return;
    }
    if (scope === 'pending') {
      navigate('/pending', { replace: true });
    }
  }, [loading, isAuthenticated, scope, navigate]);

  useEffect(() => {
    if (user?.phone) setPhone(user.phone);
  }, [user?.phone]);

  useEffect(() => {
    if (scope !== 'renewal') return;
    billingApi
      .subscription()
      .then(setSubscription)
      .catch((e) => setError((e as NormalizedError).message));
  }, [scope]);

  useEffect(() => {
    if (!checkoutRequestId) return;
    let cancelled = false;
    let timer: number | undefined;
    pollStartedAt.current = Date.now();

    const poll = async () => {
      if (cancelled) return;
      if (Date.now() - (pollStartedAt.current || 0) >= POLL_TIMEOUT_MS) {
        setError('No payment confirmation received. Check your M-Pesa prompt and try again.');
        setCheckoutRequestId(null);
        setChecking(false);
        return;
      }

      try {
        const result = await billingApi.renewalStatus(checkoutRequestId);
        if (cancelled) return;

        if (result.status === 'success') {
          setPaid(true);
          setChecking(false);
          timer = window.setTimeout(() => window.location.reload(), 1500);
          return;
        }

        if (result.status === 'failed') {
          setError('Payment was declined or cancelled. Please try again.');
          setCheckoutRequestId(null);
          setChecking(false);
          return;
        }
      } catch (e) {
        const err = e as NormalizedError;
        if (err.status !== 0) {
          setError(err.message);
          setCheckoutRequestId(null);
          setChecking(false);
          return;
        }
      }

      timer = window.setTimeout(poll, POLL_INTERVAL_MS);
    };

    void poll();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [checkoutRequestId]);

  const handleRenew = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setChecking(true);
    try {
      const result = await billingApi.startRenewal(phone);
      setCheckoutRequestId(result.checkoutRequestId);
    } catch (e) {
      setError((e as NormalizedError).message);
      setChecking(false);
    }
  };

  if (loading || !isAuthenticated || scope !== 'renewal') {
    return (
      <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  const price = subscription?.plan.price;
  const renewalAvailable =
    Boolean(price && price.amount > 0) &&
    (price?.interval === 'month' || price?.interval === 'year');

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-background px-4 py-10">
      <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card p-8 shadow-sm">
        <div className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
            <CreditCard className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-xl font-semibold text-foreground">
            Renew your subscription
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Your account access is paused until your subscription is renewed.
          </p>
        </div>

        {subscription ? (
          <div className="mt-6 space-y-2 rounded-xl border border-border bg-muted/40 p-4 text-sm">
            <Row label="Business" value={subscription.plan.name} />
            <Row
              label="Renewal"
              value={
                price
                  ? `${price.interval === 'year' ? 'Annual' : 'Monthly'} · ${formatMoney(
                      price.amount,
                      price.currency || subscription.subscriptionCurrency
                    )}`
                  : 'Contact support'
              }
            />
            <Row label="Expired" value={formatDate(subscription.periodEnd || undefined)} />
          </div>
        ) : null}

        {paid ? (
          <div className="mt-6 rounded-lg border border-success/30 bg-success/10 p-4 text-center text-sm text-success">
            Payment received. Your account is being reactivated...
          </div>
        ) : renewalAvailable ? (
          <form onSubmit={handleRenew} className="mt-6 space-y-4">
            <FormField
              label="M-Pesa phone number"
              htmlFor="renew-phone"
              required
              hint="We’ll send a payment prompt to this number."
            >
              <Input
                id="renew-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="0712 345 678"
                leftIcon={<Phone className="h-4 w-4" />}
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                disabled={checking}
              />
            </FormField>
            {error ? (
              <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <Button
              type="submit"
              fullWidth
              size="lg"
              loading={checking}
              disabled={!subscription}
            >
              {checkoutRequestId ? 'Waiting for M-Pesa payment...' : 'Renew with M-Pesa'}
            </Button>
          </form>
        ) : subscription ? (
          <p className="mt-6 rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm text-foreground">
            Online renewal is unavailable for this plan. Please contact support.
          </p>
        ) : null}
        {error && !subscription ? (
          <p className="mt-6 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <div className="mt-6">
          <Button
            fullWidth
            variant="ghost"
            onClick={logout}
            leftIcon={<LogOut className="h-4 w-4" />}
          >
            Log out
          </Button>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium text-foreground">{value}</span>
    </div>
  );
}
