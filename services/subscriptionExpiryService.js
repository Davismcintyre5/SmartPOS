const Tenant = require('../models/admin/Tenant');
const Subscription = require('../models/admin/Subscription');

async function expirePastDueSubscriptions(tenantId) {
  const now = new Date();
  const tenantFilter = {
    status: 'active',
    expiresAt: { $type: 'date', $lte: now },
  };
  const subscriptionFilter = {
    status: 'active',
    periodEnd: { $type: 'date', $lte: now },
  };

  if (tenantId) {
    tenantFilter._id = tenantId;
    subscriptionFilter.tenantId = tenantId;
  }

  const [tenants, subscriptions] = await Promise.all([
    Tenant.updateMany(tenantFilter, { $set: { status: 'expired' } }),
    Subscription.updateMany(subscriptionFilter, { $set: { status: 'expired' } }),
  ]);

  return {
    tenants: tenants.modifiedCount,
    subscriptions: subscriptions.modifiedCount,
  };
}

function isRenewableExpiredTenant(tenant, user) {
  return Boolean(
    tenant?.status === 'expired' &&
      user?.role === 'owner' &&
      (tenant.approvedAt || user.status === 'active')
  );
}

module.exports = { expirePastDueSubscriptions, isRenewableExpiredTenant };
