const { expirePastDueSubscriptions } = require('../services/subscriptionExpiryService');
const { logger } = require('../utils/logger');

async function runSubscriptionExpiry() {
  const expired = await expirePastDueSubscriptions();

  if (expired.tenants || expired.subscriptions) {
    logger.info(expired, 'past-due subscriptions expired');
  }
}

module.exports = { runSubscriptionExpiry };
