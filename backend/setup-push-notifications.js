#!/usr/bin/env node
/* ============================================
   RoadAssist — setup-push-notifications.js
   Generate VAPID keys for push notifications
   ============================================ */

const fs = require('fs');
const path = require('path');
const webpush = require('web-push');

console.log('\n🔔 RoadAssist Push Notifications Setup\n');
console.log('=' .repeat(50));

// Generate VAPID keys
console.log('\n📌 Generating VAPID keys...\n');
const vapidKeys = webpush.generateVAPIDKeys();

console.log('✅ VAPID Keys generated successfully!\n');
console.log('PUBLIC KEY:');
console.log(vapidKeys.publicKey);
console.log('\nPRIVATE KEY:');
console.log(vapidKeys.privateKey);
console.log('\n' + '='.repeat(50));

// Check if .env exists
const envPath = path.join(__dirname, '.env');
const envExamplePath = path.join(__dirname, '.env.example');

if (fs.existsSync(envPath)) {
  console.log('\n✏️  .env file found. Updating with VAPID keys...\n');
  
  let envContent = fs.readFileSync(envPath, 'utf-8');
  
  // Replace or add VAPID keys
  const publicKeyRegex = /VAPID_PUBLIC_KEY=.*/;
  const privateKeyRegex = /VAPID_PRIVATE_KEY=.*/;
  
  if (publicKeyRegex.test(envContent)) {
    envContent = envContent.replace(publicKeyRegex, `VAPID_PUBLIC_KEY=${vapidKeys.publicKey}`);
  } else {
    envContent += `\n# Push Notifications\nVAPID_PUBLIC_KEY=${vapidKeys.publicKey}\n`;
  }
  
  if (privateKeyRegex.test(envContent)) {
    envContent = envContent.replace(privateKeyRegex, `VAPID_PRIVATE_KEY=${vapidKeys.privateKey}`);
  } else {
    envContent += `VAPID_PRIVATE_KEY=${vapidKeys.privateKey}\n`;
  }
  
  fs.writeFileSync(envPath, envContent);
  console.log('✅ .env file updated!\n');
} else if (fs.existsSync(envExamplePath)) {
  console.log('\n📄 Creating .env from .env.example...\n');
  let envContent = fs.readFileSync(envExamplePath, 'utf-8');
  
  // Replace VAPID keys
  envContent = envContent.replace(/VAPID_PUBLIC_KEY=/, `VAPID_PUBLIC_KEY=${vapidKeys.publicKey}`);
  envContent = envContent.replace(/VAPID_PRIVATE_KEY=/, `VAPID_PRIVATE_KEY=${vapidKeys.privateKey}`);
  
  fs.writeFileSync(envPath, envContent);
  console.log('✅ .env file created with VAPID keys!\n');
} else {
  console.log('\n⚠️  No .env or .env.example file found.');
  console.log('📝 Please manually add these to your .env file:\n');
  console.log(`VAPID_PUBLIC_KEY=${vapidKeys.publicKey}`);
  console.log(`VAPID_PRIVATE_KEY=${vapidKeys.privateKey}\n`);
}

console.log('=' .repeat(50));
console.log('\n📚 Next Steps:');
console.log('1. npm install (if not already done)');
console.log('2. Run database migration: npm run migrate');
console.log('3. Start the server: npm start');
console.log('4. Users will receive push notifications!\n');
console.log('📖 For detailed setup: See PUSH_NOTIFICATIONS_SETUP.md\n');
