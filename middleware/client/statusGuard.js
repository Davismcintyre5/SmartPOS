const { ApiError } = require('../../utils/apiError');
const Tenant = require('../../models/admin/Tenant');
const User = require('../../models/client/User');
const {
  expirePastDueSubscriptions,
  isRenewableExpiredTenant,
} = require('../../services/subscriptionExpiryService');
const { asyncHandler } = require('../../utils/asyncHandler');

function requireActive(req, _res, next) {
  if (req.user?.scope !== 'active') {
    throw ApiError.forbidden('PENDING', 'Account not active');
  }
  next();
}

function allowPending(req, _res, next) {
  if (!['active', 'pending'].includes(req.user?.scope)) {
    throw ApiError.forbidden('INACTIVE', 'Account inactive');
  }
  next();
}

function requireRenewal(req, _res, next) {
  if (req.user?.scope !== 'renewal' || req.user?.role !== 'owner') {
    throw ApiError.forbidden('RENEWAL_ONLY', 'Renewal access required');
  }
  next();
}

const requireAppAccess = asyncHandler(async (req, _res, next) => {
  if (req.user?.scope === 'renewal') {
    throw ApiError.forbidden(
      'ACCOUNT_RENEWAL_REQUIRED',
      'Subscription expired. Renew your plan to continue.'
    );
  }

  if (req.user?.scope !== 'active') {
    next();
    return;
  }

  const tenant = await Tenant.findById(req.tenantId)
    .select('status expiresAt approvedAt')
    .lean();
  if (!tenant) throw ApiError.notFound('TENANT_NOT_FOUND', 'Tenant not found');

  const pastDue =
    tenant.status === 'active' &&
    tenant.expiresAt instanceof Date &&
    tenant.expiresAt <= new Date();

  if (pastDue) {
    await expirePastDueSubscriptions(req.tenantId);
    tenant.status = 'expired';
  }

  const owner =
    tenant.status === 'expired' &&
    req.user?.role === 'owner' &&
    !tenant.approvedAt
      ? await User.findById(req.user.id).select('status').lean()
      : null;
  if (isRenewableExpiredTenant(tenant, { ...req.user, status: owner?.status })) {
    throw ApiError.forbidden(
      'ACCOUNT_RENEWAL_REQUIRED',
      'Subscription expired. Renew your plan to continue.'
    );
  }

  if (tenant.status !== 'active') {
    throw ApiError.forbidden('ACCOUNT_INACTIVE', 'Account is inactive.');
  }

  next();
});

module.exports = { requireActive, allowPending, requireRenewal, requireAppAccess };