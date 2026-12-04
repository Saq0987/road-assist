/* ============================================
   RoadAssist — routes/users.js
   ============================================ */
const router = require('express').Router();
const { body, validationResult } = require('express-validator');
const { User, Request } = require('../models');
const { protect } = require('../middleware/auth');
const { normalizePhone } = require('../utils/accessControl');
const bcrypt = require('bcryptjs');

/* GET profile */
router.get('/profile', protect, async (req, res) => {
  try {
    const stats = await Request.findAll({
      where: { userId: req.user.id },
      attributes: ['status'],
      raw: true
    });
    const completed = stats.filter(r => r.status === 'completed').length;
    res.json({ success: true, data: { ...req.user.toJSON(), stats: { total: stats.length, completed } } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* UPDATE profile */
router.patch('/profile', protect, [
  body('name').optional().isString().trim().notEmpty().withMessage('Name cannot be empty'),
  body('phone').optional().customSanitizer(normalizePhone).matches(/^[+\d]{10,15}$/).withMessage('Valid phone required')
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, message: errors.array()[0].msg, errors: errors.array() });
  }

  try {
    const updates = {};
    if (req.body.name !== undefined) updates.name = req.body.name;
    if (req.body.phone !== undefined) updates.phone = req.body.phone;
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ success: false, message: 'No profile fields provided' });
    }
    await req.user.update(updates);
    res.json({ success: true, data: req.user });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/* CHANGE password */
router.patch('/password', protect, [
  body('currentPassword').isString().notEmpty().withMessage('Current password required'),
  body('newPassword').isString().isLength({ min: 6, max: 128 }).withMessage('New password must be 6-128 characters')
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, message: errors.array()[0].msg, errors: errors.array() });
  }

  try {
    const { currentPassword, newPassword } = req.body;
    const user = await User.findByPk(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const match = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!match) return res.status(400).json({ success: false, message: 'Current password incorrect' });

    const hash = await bcrypt.hash(newPassword, 12);
    await user.update({ passwordHash: hash });
    res.json({ success: true, message: 'Password updated' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
