/* ============================================
   RoadAssist — config/seed.js
   Creates a default admin account and one verified provider profile.
   ============================================ */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { User, Provider, sequelize } = require('../models');

function resolveSeedPassword(envVarName) {
  const configured = process.env[envVarName];
  if (configured && configured.length >= 8) {
    return { password: configured, generated: false };
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`${envVarName} (min 8 chars) is required when seeding in production.`);
  }
  return {
    password: crypto.randomBytes(12).toString('base64url'),
    generated: true
  };
}

(async () => {
  await sequelize.sync({ alter: false });

  const adminEmail = process.env.SEED_ADMIN_EMAIL || 'admin@roadassist.local';
  const adminName = process.env.SEED_ADMIN_NAME || 'RoadAssist Admin';
  const adminPhone = process.env.SEED_ADMIN_PHONE || '9999999999';

  const providerEmail = process.env.SEED_PROVIDER_EMAIL || 'provider@roadassist.local';
  const providerName = process.env.SEED_PROVIDER_NAME || 'Default Provider';
  const providerPhone = process.env.SEED_PROVIDER_PHONE || '8888888888';
  const providerVehicleInfo = process.env.SEED_PROVIDER_VEHICLE_INFO || 'Service Van';

  // Admin user
  let admin = await User.findOne({ where: { email: adminEmail } });
  if (!admin) {
    const { password, generated } = resolveSeedPassword('SEED_ADMIN_PASSWORD');
    const passwordHash = await bcrypt.hash(password, 12);
    admin = await User.create({
      name: adminName,
      email: adminEmail,
      phone: adminPhone,
      passwordHash,
      role: 'admin',
      isActive: true
    });
    console.log(`✅ Seeded admin: ${adminEmail}`);
    if (generated) {
      console.log(`🔑 Generated admin password (save now): ${password}`);
    }
  } else {
    console.log(`ℹ️ Admin already exists: ${adminEmail}`);
  }

  // Provider user + profile
  let providerUser = await User.findOne({ where: { email: providerEmail } });
  if (!providerUser) {
    const { password, generated } = resolveSeedPassword('SEED_PROVIDER_PASSWORD');
    const passwordHash = await bcrypt.hash(password, 12);
    providerUser = await User.create({
      name: providerName,
      email: providerEmail,
      phone: providerPhone,
      passwordHash,
      role: 'provider',
      isActive: true
    });
    console.log(`✅ Seeded provider user: ${providerEmail}`);
    if (generated) {
      console.log(`🔑 Generated provider password (save now): ${password}`);
    }
  }

  const providerProfile = await Provider.findOne({ where: { userId: providerUser.id } });
  if (!providerProfile) {
    await Provider.create({
      userId: providerUser.id,
      name: providerName,
      phone: providerPhone,
      vehicleInfo: providerVehicleInfo,
      serviceTypes: ['fuel', 'mechanic', 'battery', 'tyre', 'towing', 'sos'],
      isAvailable: true,
      isVerified: true,
      currentLat: Number(process.env.SEED_PROVIDER_LAT || 17.385),
      currentLng: Number(process.env.SEED_PROVIDER_LNG || 78.4867)
    });
    console.log('✅ Seeded verified provider profile');
  } else {
    const updates = {};
    if (!providerProfile.isVerified) updates.isVerified = true;
    if (providerProfile.currentLat === null || providerProfile.currentLng === null) {
      updates.currentLat = Number(process.env.SEED_PROVIDER_LAT || 17.385);
      updates.currentLng = Number(process.env.SEED_PROVIDER_LNG || 78.4867);
    }
    if (Object.keys(updates).length > 0) {
      await providerProfile.update(updates);
      console.log('✅ Updated seeded provider verification/coordinates');
    } else {
      console.log('ℹ️ Provider profile already exists');
    }
  }

  process.exit(0);
})().catch((err) => {
  console.error('❌ Seed failed:', err?.message || err);
  process.exit(1);
});
