const { asyncHandler } = require('../../utils/asyncHandler');
const { ok } = require('../../utils/apiResponse');
const { ApiError } = require('../../utils/apiError');
const User = require('../../models/client/User');
const Tenant = require('../../models/admin/Tenant');
const Invoice = require('../../models/client/Invoice');
const emailService = require('../../services/emailService');
const {
  expirePastDueSubscriptions,
  isRenewableExpiredTenant,
} = require('../../services/subscriptionExpiryService');
const {
  comparePassword,
  hashPassword,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} = require('../../utils/jwt');

const logout = asyncHandler(async (_req, res) => {
  return ok(res, { loggedOut: true });
});

const me = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id).lean();
  if (!user) throw ApiError.notFound('USER_NOT_FOUND', 'User not found');

  await expirePastDueSubscriptions(req.user.tenantId);
  const tenant = await Tenant.findById(req.user.tenantId).lean();
  if (!tenant) throw ApiError.notFound('TENANT_NOT_FOUND', 'Tenant not found');

  let invoice = null;
  if (tenant.status !== 'active') {
    invoice = await Invoice.findOne({ tenantId: tenant._id })
      .sort({ createdAt: -1 })
      .lean();
  }

  const scope = isRenewableExpiredTenant(tenant, user) ? 'renewal' : req.user.scope;

  return ok(res, {
    user: {
      id: user._id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      role: user.role,
      status: user.status,
      mustChangePassword: user.mustChangePassword,
    },
    tenant: {
      id: tenant._id,
      name: tenant.name,
      status: tenant.status,
      planId: tenant.planId,
    },
    scope,
    invoice: invoice
      ? {
          invoiceNumber: invoice.invoiceNumber,
          total: invoice.total,
          amountDue: invoice.amountDue,
          currency: invoice.currency,
          dueDate: invoice.dueDate,
          issuedAt: invoice.issuedAt,
          status: invoice.status,
          paymentInstructions: invoice.paymentInstructions || [],
        }
      : null,
  });
});

const refresh = asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;
  if (!refreshToken) throw ApiError.badRequest('NO_REFRESH', 'Refresh token required');

  const payload = verifyRefreshToken(refreshToken);
  if (payload.scope === 'platform') throw ApiError.forbidden('NOT_CLIENT', 'Invalid scope');

  const user = await User.findById(payload.sub);
  if (!user) throw ApiError.unauthorized('INVALID_USER', 'User not found');
  if (!['active', 'pending_user'].includes(user.status)) {
    throw ApiError.forbidden('INACTIVE', 'Account inactive');
  }

  await expirePastDueSubscriptions(user.tenantId);
  const tenant = await Tenant.findById(user.tenantId).lean();
  if (!tenant) throw ApiError.notFound('TENANT_NOT_FOUND', 'Tenant not found');
  if (['rejected', 'suspended'].includes(tenant.status)) {
    throw ApiError.forbidden('ACCOUNT_INACTIVE', 'Account is inactive. Contact support.');
  }
  const renewalEligible = isRenewableExpiredTenant(tenant, user);
  if (tenant.status === 'expired' && !renewalEligible) {
    throw ApiError.forbidden(
      'ACCOUNT_EXPIRED',
      tenant.approvedAt
        ? 'Subscription expired. Ask the account owner to renew.'
        : 'Registration expired'
    );
  }

  const scope =
    renewalEligible
      ? 'renewal'
      : tenant.status === 'active' && user.status === 'active'
      ? 'active'
      : 'pending';
  const newPayload = {
    sub: user._id.toString(),
    tenantId: user.tenantId.toString(),
    role: user.role,
    scope,
  };

  return ok(res, {
    accessToken: signAccessToken(newPayload),
    refreshToken: signRefreshToken(newPayload),
  });
});

const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    throw ApiError.badRequest('MISSING_FIELDS', 'Both passwords required');
  }
  if (newPassword.length < 8) {
    throw ApiError.badRequest('WEAK_PASSWORD', 'Password must be at least 8 characters');
  }

  const user = await User.findById(req.user.id).select('+passwordHash');
  if (!user) throw ApiError.notFound('USER_NOT_FOUND', 'User not found');

  const valid = await comparePassword(currentPassword, user.passwordHash);
  if (!valid) throw ApiError.unauthorized('INVALID_PASSWORD', 'Current password is incorrect');

  user.passwordHash = await hashPassword(newPassword);
  user.mustChangePassword = false;
  await user.save();

  emailService
    .sendPasswordChangedEmail(user.email, {
      fullName: user.fullName,
      when: new Date().toISOString(),
      ip: req.ip,
    })
    .catch(() => {});

  return ok(res, { changed: true });
});

module.exports = { logout, me, refresh, changePassword };