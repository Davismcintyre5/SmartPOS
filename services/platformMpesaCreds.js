const { env } = require('../config/env');

function getPlatformMpesaCreds() {
  if (
    !env.mpesa.consumerKey ||
    !env.mpesa.consumerSecret ||
    !env.mpesa.shortcode ||
    !env.mpesa.passkey
  ) {
    return null;
  }

  const tillNumber = env.mpesa.tillNumber || '';
  const isBuyGoods = Boolean(tillNumber);

  return {
    tenantId: 'platform',
    env: env.mpesa.env,
    shortcode: env.mpesa.shortcode,
    partyB: isBuyGoods ? tillNumber : env.mpesa.shortcode,
    transactionType:
      env.mpesa.transactionType ||
      (isBuyGoods ? 'CustomerBuyGoodsOnline' : 'CustomerPayBillOnline'),
    accountReferenceDefault: isBuyGoods ? tillNumber : 'SUBSCRIPTION',
    consumerKey: env.mpesa.consumerKey,
    consumerSecret: env.mpesa.consumerSecret,
    passkey: env.mpesa.passkey,
    callbackUrl: env.mpesa.callbackUrl,
  };
}

module.exports = { getPlatformMpesaCreds };
