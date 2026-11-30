const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Synchronous Mutex Lock for atomic mutations
let dbLock = false;
const queue = [];

function acquireLock() {
  return new Promise((resolve) => {
    if (!dbLock) {
      dbLock = true;
      resolve();
    } else {
      queue.push(resolve);
    }
  });
}

function releaseLock() {
  if (queue.length > 0) {
    const next = queue.shift();
    next();
  } else {
    dbLock = false;
  }
}

class Store {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw);
        // Ensure all required collections exist
        parsed.staff = parsed.staff || [];
        parsed.orders = parsed.orders || [];
        parsed.requests = parsed.requests || [];
        parsed.tables = parsed.tables || [];
        parsed.attendance = parsed.attendance || [];
        parsed.leaves = parsed.leaves || [];
        parsed.financials = parsed.financials || {
          todayRevenue: 0,
          collections: { cash: 0, upi: 0, card: 0 },
          expectedCash: 0,
          actualDrawerCash: 0
        };
        parsed.bills = parsed.bills || [];
        parsed.pettyCash = parsed.pettyCash || [];
        parsed.approvals = parsed.approvals || [];
        parsed.sessions = parsed.sessions || [];
        parsed.service_requests = parsed.service_requests || [];
        parsed.payments = parsed.payments || [];
        parsed.receipts = parsed.receipts || [];
        parsed.dayCloseRecords = parsed.dayCloseRecords || [];
        parsed.groups = parsed.groups || [];
        return parsed;
      }
    } catch (e) {
      console.error('Failed to load store, initializing empty store:', e);
    }
    return {
      staff: [],
      orders: [],
      requests: [],
      tables: [],
      attendance: [],
      leaves: [],
      financials: { todayRevenue: 0, collections: { cash: 0, upi: 0, card: 0 }, expectedCash: 0, actualDrawerCash: 0 },
      bills: [],
      pettyCash: [],
      approvals: [],
      sessions: [],
      service_requests: [],
      payments: [],
      receipts: [],
      dayCloseRecords: [],
      groups: []
    };
  }

  save() {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const tempPath = `${this.filePath}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(this.data, null, 2), 'utf8');
      fs.renameSync(tempPath, this.filePath);
      return true;
    } catch (err) {
      console.error('Error saving store atomically:', err);
      return false;
    }
  }

  async runTransaction(actionFn) {
    await acquireLock();
    try {
      const result = await actionFn(this.data);
      this.save();
      return result;
    } finally {
      releaseLock();
    }
  }

  getSnapshot() {
    return JSON.parse(JSON.stringify(this.data));
  }
}

module.exports = { Store };
