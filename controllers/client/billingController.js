const Plan = require('../../models/admin/Plan');
const Tenant = require('../../models/admin/Tenant');
const Payment = require('../../models/client/Payment');
const Subscription = require('../../models/admin/Subscription');
const { asyncHandler } = require('../../utils/asyncHandler');
const { ok } = require('../../utils/apiResponse');
const { ApiError } = require('../../utils/apiError');
const { expirePastDueSubscriptions } = require('../../services/subscriptionExpiryService');
const mpesaService = require('../../services/mpesaService');
const { getPlatformMpesaCreds } = require('../../services/platformMpesaCreds');

const getSubscription = asyncHandler(async (req, res) => {
  await expirePastDueSubscriptions(req.tenantId);

  const tenant = await Tenant.findById(req.tenantId).lean();
  if (!tenant) throw ApiError.notFound('TENANT_NOT_FOUND', 'Tenant not found');

  const plan = await Plan.findOne({ code: tenant.planId }).lean();

  const history = await Subscription.find({ tenantId: tenant._id })
    .sort({ createdAt: -1 })
    .limit(10)
    .lean();

  const price = plan?.price || null;
  const currency = price?.currency || 'KES';

  return ok(res, {
    plan: {
      code: tenant.planId,
      name: plan?.name || tenant.planId || 'Unknown',
      description: plan?.description || null,
      price,
      features: plan?.features || {},
      limits: plan?.limits || {},
    },
    status: tenant.status || 'unknown',
    periodStart: tenant.registeredAt || tenant.createdAt || null,
    periodEnd: tenant.expiresAt || null,
    autoRenew: true,
    subscriptionCurrency: currency,
    history: history.map((s) => ({
      _id: s._id,
      plan: s.plan,
      cycle: s.cycle,
      status: s.status,
      amountMinor: s.amountMinor || 0,
      currency: s.currency,
      periodStart: s.periodStart,
      periodEnd: s.periodEnd,
      createdAt: s.createdAt,
    })),
  });
});

const listPayments = asyncHandler(async (req, res) => {
  const payments = await Payment.find({ tenantId: req.tenantId })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  return ok(
    res,
    payments.map((p) => ({
      _id: p._id,
      amount: p.amount || 0,
      amountMinor: Math.round((p.amount || 0) * 100),
      currency: p.currency,
      method: p.method,
      status: p.status,
      reference: p.providerRef || null,
      purpose: p.invoiceId ? 'invoice' : 'sale',
      createdAt: p.createdAt,
      completedAt: p.status === 'success' ? p.updatedAt : null,
    }))
  );
});

const initiateRenewalStk = asyncHandler(async (req, res) => {
  const phone = String(req.body?.phone || '').replace(/\D/g, '');
  const normalizedPhone = /^254\d{9}$/.test(phone)
    ? phone
    : /^0\d{9}$/.test(phone)
    ? `254${phone.slice(1)}`
    : /^\d{9}$/.test(phone)
    ? `254${phone}`
    : null;

  if (!normalizedPhone) {
    throw ApiError.badRequest(
      'INVALID_PHONE',
      'Enter a valid Kenyan M-Pesa number'
    );
  }

  await expirePastDueSubscriptions(req.tenantId);
  const tenant = await Tenant.findById(req.tenantId).lean();
  if (!tenant) throw ApiError.notFound('TENANT_NOT_FOUND', 'Tenant not found');
  if (tenant.status !== 'expired') {
    throw ApiError.badRequest('RENEWAL_NOT_DUE', 'This subscription does not need renewal');
  }

  const plan = await Plan.findOne({ code: tenant.planId }).lean();
  const amount = Number(plan?.price?.amount);
  const currency = plan?.price?.currency || 'KES';
  const cycle = plan?.price?.interval || 'month';
  if (!Number.isFinite(amount) || amount <= 0 || !['month', 'year'].includes(cycle)) {
    throw ApiError.badRequest(
      'RENEWAL_UNAVAILABLE',
      'Online renewal is unavailable for this plan. Please contact support.'
    );
  }

  const creds = getPlatformMpesaCreds();
  if (!creds) {
    throw ApiError.internal(
      'MPESA_PLATFORM_NOT_CONFIGURED',
      'Subscription payments are temporarily unavailable'
    );
  }

  const checkout = await mpesaService.stkPush(creds, {
    phone: normalizedPhone,
    amount,
    accountRef: `SUB-${tenant._id.toString().slice(-8)}`,
    description: `SmartPOS ${cycle} subscription renewal`,
  });

  await Payment.create({
    tenantId: tenant._id,
    purpose: 'subscription',
    method: 'mpesa',
    amount,
    currency,
    status: 'pending',
    providerRef: checkout.checkoutRequestId,
    metadata: {
      plan: plan.code,
      cycle,
    },
  });

  return ok(res, {
    checkoutRequestId: checkout.checkoutRequestId,
    message: checkout.customerMessage,
    amount,
    currency,
  });
});

const checkRenewalStk = asyncHandler(async (req, res) => {
  const payment = await Payment.findOne({
    tenantId: req.tenantId,
    purpose: 'subscription',
    providerRef: req.params.checkoutRequestId,
  }).lean();

  if (!payment) throw ApiError.notFound('PAYMENT_NOT_FOUND', 'Payment not found');

  return ok(res, {
    status: payment.status,
    amount: payment.amount,
    currency: payment.currency,
    receipt: payment.mpesaReceipt || null,
  });
});

module.exports = {
  getSubscription,
  listPayments,
  initiateRenewalStk,
  checkRenewalStk,
};