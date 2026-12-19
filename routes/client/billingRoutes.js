const { Router } = require('express');
const c = require('../../controllers/client/billingController');
const { roles } = require('../../middleware/client/roles');
const { requireActive, requireRenewal } = require('../../middleware/client/statusGuard');

const router = Router();

router.use(roles('owner'));

router.get('/subscription', c.getSubscription);
router.get('/payments', requireActive, c.listPayments);
router.post('/renew/stk', requireRenewal, c.initiateRenewalStk);
router.get('/renew/stk/:checkoutRequestId', requireRenewal, c.checkRenewalStk);

module.exports = router;