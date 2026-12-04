# 🚀 Quick Start Guide - Backend & Frontend

## Prerequisites

- Node.js 14+ and npm
- MySQL 5.7+
- Git

---

## 🔧 Backend Setup (Node.js/Express)

### 1. Navigate to Backend Directory
```bash
cd backend
```

### 2. Create Environment File
```bash
# Copy the example file
Copy-Item .env.example -Destination .env

# Edit .env and set:
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASS=your_mysql_password
DB_NAME=roadassist_db
JWT_SECRET=your_random_secret_key_here_min_32_chars
GOOGLE_MAPS_API_KEY=your_google_maps_key
NODE_ENV=development
```

### 3. Install Dependencies
```bash
npm install
```

### 4. Generate Push Notification Keys (Optional)
```bash
npm run setup:notifications
```

### 5. Run Database Migration
```bash
npm run migrate
```

### 6. (Optional) Seed Sample Data
```bash
npm run seed
```

### 7. Start Backend Server
```bash
# Development (with auto-reload)
npm run dev

# Production
npm start
```

**Expected Output:**
```
✓ MySQL connected via Sequelize
✓ Server running on http://localhost:5000
✓ Socket.IO ready
```

---

## 🌐 Frontend Setup (HTML/CSS/JavaScript)

### Option 1: Live Server (Recommended for Development)

#### Install VS Code Extension:
1. Open VS Code
2. Go to Extensions (Ctrl+Shift+X)
3. Search "Live Server"
4. Install by Ritwick Dey

#### Start Live Server:
1. Open `frontend/pages/index.html`
2. Right-click → "Open with Live Server"
3. Browser opens on `http://localhost:3000` or similar

### Option 2: Python Simple Server
```bash
cd frontend
python -m http.server 3000
# Open http://localhost:3000/pages/
```

### Option 3: Node http-server
```bash
# Install globally
npm install -g http-server

# Run from frontend directory
cd frontend
http-server -p 3000
```

---

## ✅ Verify Integration

### 1. Test Backend API
Open browser console and run:
```javascript
// Should be running on port 5000
fetch('http://localhost:5000/api/health')
  .then(r => r.json())
  .then(console.log); // Should show { status: 'ok', ... }
```

### 2. Test Frontend API Service
```javascript
// Should automatically use localhost:5000
window.api // Should exist and have methods
window.api.getGoogleMapsKey() // Should return maps API key
```

### 3. Test Full Flow
1. Open app in browser
2. Try to register a new account
3. Check database: `mysql -u root -p roadassist_db`
4. Query: `SELECT * FROM users;`

---

## 🗂️ File Structure Overview

```
roadassist/
├── backend/
│   ├── server.js (Main entry point)
│   ├── package.json
│   ├── .env (Configuration)
│   ├── config/
│   │   ├── database.js
│   │   ├── migrate.js
│   │   └── seed.js
│   ├── models/ (Database models)
│   ├── routes/ (API endpoints)
│   ├── middleware/ (Auth, upload, etc)
│   ├── controllers/ (Business logic)
│   ├── utils/ (Helpers)
│   └── uploads/ (Image storage)
│
├── frontend/
│   ├── index.html (Landing page)
│   ├── pages/
│   │   ├── emergency.html (Main page)
│   │   ├── dashboard.html
│   │   ├── map.html
│   │   ├── profile.html
│   │   └── admin.html
│   ├── css/
│   │   ├── main.css
│   │   ├── emergency.css
│   │   ├── dashboard.css
│   │   └── map.css
│   ├── js/
│   │   ├── main.js (Shared utilities)
│   │   ├── apiService.js (API layer) ⭐ NEW
│   │   ├── apiLoader.js
│   │   ├── notificationManager.js
│   │   ├── emergency.js
│   │   ├── dashboard.js
│   │   └── map.js
│   ├── sw.js (Service Worker)
│   └── manifest.json (PWA)
│
└── ml-service/
    ├── main.py (ML model server)
    ├── requirements.txt
    └── train_models.py
```

---

## 🔄 Start Both Services (Recommended Setup)

### Terminal 1: Backend
```bash
cd backend
npm run dev
# Runs on http://localhost:5000
```

### Terminal 2: Frontend
```bash
cd frontend
# Using any of the options above
# Runs on http://localhost:3000
```

### Terminal 3: Optional - ML Service
```bash
cd ml-service
python main.py
# Runs on http://localhost:8000
```

---

## 🔐 Default Test Accounts

After running `npm run seed`, you can login with:

### Regular User:
- Email: `user@example.com`
- Password: `password123`

### Provider:
- Email: `provider@example.com`
- Password: `password123`

### Admin:
- Email: `admin@example.com`
- Password: `password123`

---

## 🧪 Test Emergency Request

1. **Login** as regular user
2. Go to **Emergency Page**
3. Fill form:
   - Select service (e.g., "Fuel Delivery")
   - Click GPS icon to detect location
   - Select vehicle type
   - Add phone number
   - Click "Dispatch Help Now"
4. **Observe**:
   - Request created in database
   - Provider assigned
   - Real-time updates via Socket.IO
   - Images uploaded to `/uploads/` folder

---

## 📊 Database Verification

```bash
# Connect to MySQL
mysql -u root -p

# Use database
USE roadassist_db;

# Check tables
SHOW TABLES;

# View users
SELECT id, name, email, role, created_at FROM users;

# View requests
SELECT id, request_number, user_id, service_type, status, created_at FROM requests;

# View images
SELECT * FROM requests WHERE image_urls IS NOT NULL;
```

---

## 🐛 Troubleshooting

### Backend Won't Start

**Error: "Cannot find module 'express'"**
```bash
# Solution: Install dependencies
npm install
```

**Error: "Connect ECONNREFUSED"**
```bash
# Solution: MySQL not running
# Start MySQL service and check credentials in .env
```

**Error: "ER_BAD_DB_ERROR"**
```bash
# Solution: Database doesn't exist
# Run migration
npm run migrate
```

### Frontend Can't Connect to Backend

**Check 1: Backend running?**
```javascript
fetch('http://localhost:5000/api/health')
  .then(r => r.json())
  .then(console.log)
```

**Check 2: URL correct?**
- In browser DevTools Network tab
- Watch API requests
- Should go to `http://localhost:5000/api/...`

**Check 3: CORS enabled?**
- Check backend server.js for CORS configuration
- Should allow localhost:3000

### Images Not Uploading

**Check 1: Upload directory exists**
```bash
# Backend directory
ls -la backend/uploads/
```

**Check 2: File sizes**
- Max 5MB per image
- Only JPEG, PNG, GIF, WebP

**Check 3: Form uses FormData**
```javascript
// Should use FormData not JSON
const formData = new FormData();
formData.append('images', file);
```

---

## 📱 Access Points

### Frontend Pages:
- Dashboard: `http://localhost:3000/pages/index.html`
- Emergency: `http://localhost:3000/pages/emergency.html`
- Map: `http://localhost:3000/pages/map.html`
- Profile: `http://localhost:3000/pages/profile.html`
- Admin: `http://localhost:3000/pages/admin.html`

### Backend API:
- Base: `http://localhost:5000/api`
- Health: `http://localhost:5000/api/health`
- Docs: Check setup guide for all endpoints

### Uploads:
- Directory: `backend/uploads/`
- Served at: `http://localhost:5000/uploads/`

---

## ✨ Health check endpoint

```bash
# From any terminal
curl http://localhost:5000/api/health

# Expected response:
# {"status":"ok","uptime":123.456,"timestamp":"2026-04-04T10:30:00Z"}
```

---

## 🎯 Next Steps

1. ✅ Backend running on port 5000
2. ✅ Frontend accessible on port 3000
3. ✅ Can login and create requests
4. ✅ Images upload successfully
5. ✅ Real-time updates work via Socket.IO

---

## 📖 Additional Resources

- Backend Integration Guide: `BACKEND_FRONTEND_INTEGRATION.md`
- Push Notifications Setup: `PUSH_NOTIFICATIONS_QUICK_START.md`
- API Reference: Full list in integration guide

---

**Everything is now connected and ready!** 🎉
