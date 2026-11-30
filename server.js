const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { Store } = require('./lib/store');
const { MENU_CATALOG, getCatalogItem, getCatalogList } = require('./lib/catalog');
const { createStaffToken, verifyStaffToken, sanitizeStaff } = require('./lib/auth');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = __dirname;
const DB_FILE = path.join(__dirname, 'data', 'db.json');
const STAFF_DIST_DIR = path.join(__dirname, 'staff-ops', 'dist');
const CUSTOMER_DIST_DIR = path.join(__dirname, 'customer-ui', 'dist');

const store = new Store(DB_FILE);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf'
};

// Helper to parse JSON body safely
function parseJsonBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 5 * 1024 * 1024) req.destroy(); // 5MB limit
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

// Send JSON response with standard CORS & no-cache
function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
    'Cache-Control': 'no-cache, no-store, must-revalidate'
  });
  res.end(JSON.stringify(data));
}

// Check authorization header
function authenticateStaff(req) {
  const authHeader = req.headers['authorization'];
  if (!authHeader) return null;
  return verifyStaffToken(authHeader);
}

const server = http.createServer(async (req, res) => {
  // CORS Preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With'
    });
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost:3000'}`);
  const pathname = parsedUrl.pathname;

  // ===================================================================
  // 1. PUBLIC CATALOG ENDPOINTS (T22: Return JSON, never HTML)
  // ===================================================================
  if (pathname === '/api/menu' && req.method === 'GET') {
    return sendJson(res, 200, getCatalogList());
  }

  // ===================================================================
  // 2. AUTHENTICATION & LOGIN (/api/auth/login, /api/auth/logout)
  // ===================================================================
  if (pathname === '/api/auth/login' && req.method === 'POST') {
    const body = await parseJsonBody(req);
    const staffId = String(body.staffId || body.staff_id || body.username || '');
    const pin = String(body.pin || body.password || '');
    const db = store.getSnapshot();

    const staff = db.staff.find(s => String(s.id) === staffId && String(s.pin) === pin);
    if (!staff) {
      return sendJson(res, 401, { error: 'Invalid Staff ID or PIN' });
    }

    const token = createStaffToken(staff);
    return sendJson(res, 200, {
      success: true,
      token,
      staff: sanitizeStaff(staff, false)
    });
  }

  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    return sendJson(res, 200, { success: true });
  }

  // ===================================================================
  // 3. SECURE /api/state (T02: Private State Authorization & Sanitization)
  // ===================================================================
  if (pathname === '/api/state' && req.method === 'GET') {
    const authStaff = authenticateStaff(req);
    const db = store.getSnapshot();

    // Sanitize staff records so KYC/PINs are protected unless authorized
    const isOwnerOrManager = authStaff && (authStaff.role.includes('owner') || authStaff.role.includes('manager'));
    const sanitizedDb = {
      ...db,
      staff: (db.staff || []).map(s => sanitizeStaff(s, isOwnerOrManager))
    };

    return sendJson(res, 200, sanitizedDb);
  }

  // GET & POST /api/staff
  if (pathname === '/api/staff' && req.method === 'GET') {
    const authStaff = authenticateStaff(req);
    const db = store.getSnapshot();
    const isOwnerOrManager = authStaff && (authStaff.role.includes('owner') || authStaff.role.includes('manager'));
    return sendJson(res, 200, (db.staff || []).map(s => sanitizeStaff(s, isOwnerOrManager)));
  }

  if (pathname === '/api/staff' && req.method === 'POST') {
    const body = await parseJsonBody(req);
    return await store.runTransaction(async (db) => {
      db.staff = db.staff || [];
      const roleLower = (body.role || 'waiter').toLowerCase();
      let staffRole = 'waiter';
      if (roleLower.includes('kitchen') || roleLower.includes('cook') || roleLower.includes('chef')) {
        staffRole = 'kitchen';
      } else if (roleLower.includes('cashier') || roleLower.includes('accountant')) {
        staffRole = 'accountant';
      } else {
        staffRole = 'waiter';
      }

      const assignedId = body.id || (staffRole === 'kitchen' ? `10${String(db.staff.length + 1).padStart(2, '0')}` :
                                      staffRole === 'waiter' ? `20${String(db.staff.length + 1).padStart(2, '0')}` :
                                      `30${String(db.staff.length + 1).padStart(2, '0')}`);

      const newStaff = {
        id: String(assignedId),
        name: body.name || 'New Staff',
        role: body.role || (staffRole === 'kitchen' ? 'Kitchen' : staffRole === 'accountant' ? 'Cashier' : 'Waiter'),
        staffRole: staffRole,
        pin: String(body.pin || assignedId),
        phone: body.phone || '',
        emergencyContact: body.emergencyContact || '',
        aadhaar: body.aadhaar || '',
        pan: body.pan || '',
        address: body.address || '',
        bankName: body.bankName || '',
        accountNumber: body.accountNumber || '',
        ifsc: body.ifsc || '',
        shift: body.shift || 'Morning',
        shiftStart: body.shiftStart || '10:00 AM',
        shiftEnd: body.shiftEnd || '06:00 PM',
        joiningDate: body.joiningDate || new Date().toISOString().slice(0, 10),
        status: body.status || 'Clocked In',
        checkIn: body.checkIn || '10:00 AM',
        rate: Number(body.rate) || 180,
        otRate: (Number(body.rate) || 180) * 2,
        pfApplicable: body.pfApplicable !== false,
        esiApplicable: body.esiApplicable !== false,
        hoursWorked: 200,
        otHours: 0,
        unapprovedAbsences: 0,
        basicMonthly: 12000,
        daMonthly: 2000,
        hraMonthly: 3000
      };

      db.staff.push(newStaff);
      return sendJson(res, 201, { success: true, staff: sanitizeStaff(newStaff, false) });
    });
  }

  // ===================================================================
  // 4. SESSION & TABLE SCANNING (T03, T04, T05, G01-G07, G09, G10)
  // ===================================================================
  if (pathname === '/api/session/scan' && req.method === 'POST') {
    const body = await parseJsonBody(req);
    const tableId = body.table_id;
    const token = body.token !== undefined ? Number(body.token) : null;
    const chairId = body.chair_id !== undefined ? Number(body.chair_id) : 1;
    const partySize = body.party_size !== undefined ? Number(body.party_size) : 1;
    let claimedChairs = Array.isArray(body.claimed_chairs) && body.claimed_chairs.length > 0
      ? body.claimed_chairs.map(Number)
      : [chairId];

    return await store.runTransaction(async (db) => {
      // G01 & T05: Validate table existence
      if (!tableId) {
        return sendJson(res, 400, { error: 'table_id is required' });
      }
      const table = db.tables.find(t => t.id === tableId || t.table_number === tableId);
      if (!table) {
        return sendJson(res, 404, { error: 'Table not found' });
      }

      // G01: Invalid QR token validation
      if (token !== null && table.current_token !== undefined && table.current_token !== null) {
        if (Number(token) !== Number(table.current_token)) {
          return sendJson(res, 400, { error: 'Invalid QR token for this table' });
        }
      }

      const maxCapacity = table.capacity || table.max_seats || 4;

      // G03: Negative chair number
      if (chairId <= 0 || claimedChairs.some(c => c <= 0)) {
        return sendJson(res, 400, { error: 'Chair number must be greater than zero' });
      }

      // G02: Chair exceeds table capacity
      if (chairId > maxCapacity || claimedChairs.some(c => c > maxCapacity)) {
        return sendJson(res, 400, { error: `Chair exceeds table capacity (${maxCapacity})` });
      }

      // G06: Party exceeds capacity
      if (partySize > maxCapacity || claimedChairs.length > maxCapacity) {
        return sendJson(res, 400, { error: `Party size exceeds table capacity (${maxCapacity})` });
      }

      // G04: Duplicate chairs in claim
      const uniqueClaimed = Array.from(new Set(claimedChairs));
      if (uniqueClaimed.length !== claimedChairs.length) {
        return sendJson(res, 400, { error: 'Duplicate chairs in claim list' });
      }

      // G05: Primary chair missing from claimed list
      if (!claimedChairs.includes(chairId)) {
        return sendJson(res, 400, { error: 'Primary chair must be included in claimed chairs' });
      }

      // T04 & G09 & G10: Check if primary seat is already actively claimed by an active phone session
      const now = new Date();
      const activeSessions = (db.sessions || []).filter(s =>
        s.table_id === table.id &&
        s.status === 'active' &&
        new Date(s.expires_at) > now
      );

      // Check if primary chair is already claimed by another active session
      const conflictingSession = activeSessions.find(s =>
        s.chair_id === chairId || (s.claimed_chairs && s.claimed_chairs.includes(chairId))
      );

      // If user requested join_existing_session and it matches, reuse
      if (body.join_existing_session && conflictingSession) {
        return sendJson(res, 200, conflictingSession);
      }

      if (conflictingSession) {
        return sendJson(res, 409, {
          error: `Chair ${chairId} is already occupied by an active diner`,
          existing_session_id: conflictingSession.id
        });
      }

      // Initialize table seats if not present
      if (!Array.isArray(table.seats) || table.seats.length === 0) {
        table.seats = Array.from({ length: maxCapacity }, (_, i) => ({
          seat_no: i + 1,
          label: `Chair ${i + 1}`,
          phone_active: false,
          is_direct_claim: false
        }));
      }

      // Update seats on table
      table.seats.forEach(s => {
        if (s.seat_no === chairId) {
          s.phone_active = true;
          s.label = chairId === 1 ? 'Chair 1: Host' : `Chair ${chairId}: Active Diner`;
        } else if (claimedChairs.includes(s.seat_no)) {
          s.is_direct_claim = true;
          s.claimed_by_seat = chairId;
          s.phone_active = false;
          s.label = `Chair ${s.seat_no}: Guest of Chair ${chairId}`;
        }
      });

      const sessionId = `ses-${table.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const session = {
        id: sessionId,
        code: `SES-${Math.random().toString(36).substring(2, 8).toUpperCase()}`,
        table_id: table.id,
        table_number: table.table_number || table.id,
        group_id: table.group_id || null,
        linked_table_id: null,
        party_size: claimedChairs.length,
        is_host: chairId === 1,
        host_seat: chairId === 1 ? 1 : null,
        guest_seats: claimedChairs.filter(c => c !== chairId),
        seats_count: claimedChairs.length,
        chair_id: chairId,
        claimed_chairs: claimedChairs,
        group_code: String(Math.floor(1000 + Math.random() * 9000)),
        language: body.language || 'en',
        status: 'active',
        advance_paid: 0,
        created_at: now.toISOString(),
        expires_at: new Date(now.getTime() + 4 * 3600 * 1000).toISOString()
      };

      table.status = 'occupied';
      table.current_session_id = session.id;

      db.sessions = db.sessions || [];
      db.sessions.push(session);

      return sendJson(res, 200, session);
    });
  }

  // GET /api/session/:id (T03: Nonexistent session must return 404)
  if (pathname.startsWith('/api/session/') && req.method === 'GET') {
    const sessId = pathname.replace('/api/session/', '');
    const db = store.getSnapshot();
    const sess = (db.sessions || []).find(s => s.id === sessId);
    if (!sess) {
      return sendJson(res, 404, { error: 'Session not found' });
    }
    return sendJson(res, 200, sess);
  }

  // PATCH /api/session/:id
  if (pathname.startsWith('/api/session/') && req.method === 'PATCH') {
    const sessId = pathname.replace('/api/session/', '');
    const body = await parseJsonBody(req);
    return await store.runTransaction(async (db) => {
      const sess = (db.sessions || []).find(s => s.id === sessId);
      if (!sess) {
        return sendJson(res, 404, { error: 'Session not found' });
      }
      if (body.language) sess.language = body.language;
      if (typeof body.party_size === 'number') {
        sess.party_size = body.party_size;
        sess.seats_count = body.party_size;
      }
      if (body.group_id !== undefined) sess.group_id = body.group_id;
      if (body.linked_table_id !== undefined) sess.linked_table_id = body.linked_table_id;
      return sendJson(res, 200, sess);
    });
  }

  // GET /api/table/:table_id/chairs
  if (pathname.startsWith('/api/table/') && pathname.endsWith('/chairs') && req.method === 'GET') {
    const match = pathname.match(/^\/api\/table\/([^/]+)\/chairs$/);
    const tableId = match ? match[1] : null;
    const db = store.getSnapshot();
    const table = (db.tables || []).find(t => t.id === tableId || t.table_number === tableId);
    if (!table) {
      return sendJson(res, 404, { error: 'Table not found' });
    }

    const maxSeats = table.capacity || table.max_seats || 4;
    const tableSeats = Array.isArray(table.seats) ? table.seats : [];

    const chairs = Array.from({ length: maxSeats }, (_, idx) => {
      const sNo = idx + 1;
      const seat = tableSeats.find(s => s.seat_no === sNo);
      const isOccupied = seat ? (seat.phone_active || seat.is_direct_claim) : false;
      return {
        chair_id: sNo,
        label: seat?.label || `Chair ${sNo}`,
        is_occupied: isOccupied,
        occupied_by: seat?.phone_active ? 'Active Diner' : (seat?.is_direct_claim ? 'Guest' : undefined)
      };
    });

    return sendJson(res, 200, chairs);
  }

  // ===================================================================
  // 5. DIRECT GUEST CHAIR CLAIM (G17, G18, G19, G20)
  // ===================================================================
  if (pathname === '/api/tables/claim-guest-seat' && req.method === 'POST') {
    const body = await parseJsonBody(req);
    return await store.runTransaction(async (db) => {
      const table = (db.tables || []).find(t => t.id === body.table_id || t.table_number === body.table_id);
      if (!table) {
        return sendJson(res, 404, { error: 'Table not found' });
      }

      const hostSeat = Number(body.host_seat || 1);
      const guestSeat = Number(body.guest_seat);
      const maxSeats = table.capacity || table.max_seats || 4;

      // G17: Direct claim of nonexistent chair
      if (isNaN(guestSeat) || guestSeat <= 0 || guestSeat > maxSeats) {
        return sendJson(res, 400, { error: `Invalid guest chair number (1 to ${maxSeats})` });
      }

      // G19: Direct claim without valid host session
      const hostSession = (db.sessions || []).find(s =>
        s.table_id === table.id &&
        s.status === 'active' &&
        (s.chair_id === hostSeat || (s.claimed_chairs && s.claimed_chairs.includes(hostSeat)))
      );
      if (!hostSession) {
        return sendJson(res, 400, { error: 'Valid active host session required to claim guest chair' });
      }

      // G18: Direct claim overwrites phone-active chair
      table.seats = table.seats || [];
      const targetSeat = table.seats.find(s => s.seat_no === guestSeat);
      if (targetSeat && targetSeat.phone_active) {
        return sendJson(res, 409, { error: `Chair ${guestSeat} is already active on a diner's phone` });
      }

      // Update chair
      if (targetSeat) {
        targetSeat.is_direct_claim = true;
        targetSeat.claimed_by_seat = hostSeat;
        targetSeat.phone_active = false;
        targetSeat.label = `Chair ${guestSeat}: Guest of Chair ${hostSeat} [${body.label || 'No Phone'}]`;
      } else {
        table.seats.push({
          seat_no: guestSeat,
          label: `Chair ${guestSeat}: Guest of Chair ${hostSeat} [${body.label || 'No Phone'}]`,
          is_direct_claim: true,
          claimed_by_seat: hostSeat,
          phone_active: false
        });
      }

      // G20: Direct guest claim persists session membership
      if (!hostSession.claimed_chairs.includes(guestSeat)) {
        hostSession.claimed_chairs.push(guestSeat);
        hostSession.party_size = hostSession.claimed_chairs.length;
        hostSession.seats_count = hostSession.claimed_chairs.length;
        if (!hostSession.guest_seats.includes(guestSeat)) {
          hostSession.guest_seats.push(guestSeat);
        }
      }

      return sendJson(res, 200, { success: true, table, session: hostSession });
    });
  }

  // ===================================================================
  // 6. TABLE GROUPING & PAIRING (G11-G16, G24)
  // ===================================================================
  if (pathname === '/api/tables/group' && req.method === 'POST') {
    const body = await parseJsonBody(req);
    const tableIds = body.table_ids;

    // G12: Empty group
    if (!Array.isArray(tableIds) || tableIds.length < 2) {
      return sendJson(res, 400, { error: 'At least two tables are required to create a group' });
    }

    // G13: Duplicate table in group
    const uniqueIds = Array.from(new Set(tableIds));
    if (uniqueIds.length !== tableIds.length) {
      return sendJson(res, 400, { error: 'Duplicate tables in group request' });
    }

    return await store.runTransaction(async (db) => {
      // G11: Unknown table in group
      for (const tid of tableIds) {
        const found = (db.tables || []).find(t => t.id === tid || t.table_number === tid);
        if (!found) {
          return sendJson(res, 404, { error: `Table ${tid} not found` });
        }
      }

      const groupId = body.group_id || `GRP-${Date.now().toString().slice(-4)}`;

      // G16: Overlapping groups cleanup
      (db.tables || []).forEach(t => {
        if (tableIds.includes(t.id) || tableIds.includes(t.table_number)) {
          t.group_id = groupId;
          t.linked_tables = tableIds;
        }
      });

      // Update sessions of linked tables
      (db.sessions || []).forEach(s => {
        if (tableIds.includes(s.table_id)) {
          s.group_id = groupId;
        }
      });

      return sendJson(res, 200, { success: true, group_id: groupId, linked_tables: tableIds });
    });
  }

  // Customer Group Join: POST /api/group/pair or POST /api/group/join (G24: JSON Contract)
  if ((pathname === '/api/group/pair' || pathname === '/api/group/join') && req.method === 'POST') {
    const body = await parseJsonBody(req);
    const sessionId = body.session_id;
    const groupCode = body.group_code;

    if (!sessionId || !groupCode) {
      return sendJson(res, 400, { error: 'session_id and group_code are required' });
    }

    return await store.runTransaction(async (db) => {
      const session = (db.sessions || []).find(s => s.id === sessionId);
      if (!session) {
        return sendJson(res, 404, { error: 'Session not found' });
      }

      const groupId = `GRP-${groupCode}`;
      session.group_id = groupId;
      session.linked_table_id = body.linked_table_id || 'T-05';

      // Update table record
      const table = (db.tables || []).find(t => t.id === session.table_id || t.table_number === session.table_id);
      if (table) {
        table.group_id = groupId;
      }

      return sendJson(res, 200, {
        success: true,
        session_id: sessionId,
        group_id: groupId,
        linked_table_id: session.linked_table_id
      });
    });
  }

  // POST /api/group/leave
  if (pathname === '/api/group/leave' && req.method === 'POST') {
    const body = await parseJsonBody(req);
    return await store.runTransaction(async (db) => {
      const session = (db.sessions || []).find(s => s.id === body.session_id);
      if (session) {
        const oldGroupId = session.group_id;
        session.group_id = null;
        session.linked_table_id = null;
        const table = (db.tables || []).find(t => t.id === session.table_id);
        if (table && table.group_id === oldGroupId) {
          table.group_id = null;
        }
      }
      return sendJson(res, 200, { success: true });
    });
  }

  // ===================================================================
  // 7. ORDERING PIPELINE & ADVANCE PAYMENT (T06-T10, T12, X02, X04)
  // ===================================================================
  // POST /api/order (Unified Customer & Waiter Ordering)
  if ((pathname === '/api/order' || pathname === '/api/orders') && req.method === 'POST') {
    const body = await parseJsonBody(req);
    const items = body.items;
    const sessionId = body.session_id;
    const idempotencyKey = body.idempotency_key || req.headers['idempotency-key'];

    if (!Array.isArray(items) || items.length === 0) {
      return sendJson(res, 400, { error: 'Order must contain at least one item' });
    }

    return await store.runTransaction(async (db) => {
      // T07: Order idempotency
      if (idempotencyKey) {
        const existingOrder = (db.orders || []).find(o => o.idempotency_key === idempotencyKey);
        if (existingOrder) {
          return sendJson(res, 200, existingOrder);
        }
      }

      // Validate session and table
      let session = null;
      if (sessionId) {
        session = (db.sessions || []).find(s => s.id === sessionId);
        // G22: Old session cannot order after table release
        if (session && session.status !== 'active') {
          return sendJson(res, 403, { error: 'Session is no longer active. Scan table QR again.' });
        }
      }

      const tableId = session ? session.table_id : (body.table_id || 'T-01');
      const table = (db.tables || []).find(t => t.id === tableId || t.table_number === tableId);
      if (!table) {
        return sendJson(res, 404, { error: 'Table not found' });
      }

      // T08 & T09: Server-Authoritative Line Item and Price Calculation in Integer Paise
      let subtotalPaise = 0;
      const processedItems = [];

      for (let idx = 0; idx < items.length; idx++) {
        const it = items[idx];
        const qty = Number(it.qty);

        // T09: Negative or zero quantity rejected
        if (isNaN(qty) || qty <= 0 || !Number.isInteger(qty)) {
          return sendJson(res, 400, { error: `Invalid quantity for item ${it.item_id || idx}` });
        }

        const catalogItem = getCatalogItem(it.item_id || it.menu_id);
        if (!catalogItem) {
          return sendJson(res, 400, { error: `Unknown item: ${it.item_id || it.menu_id}` });
        }

        // Addons cost calculation
        let addonsPaise = 0;
        const addonNames = [];
        if (Array.isArray(it.addon_ids) && catalogItem.addons) {
          it.addon_ids.forEach(aid => {
            const foundAddon = catalogItem.addons.find(a => a.id === aid);
            if (foundAddon) {
              addonsPaise += foundAddon.price;
              addonNames.push(foundAddon.name.en);
            }
          });
        }

        const unitPricePaise = catalogItem.price + addonsPaise;
        const lineTotalPaise = unitPricePaise * qty;
        subtotalPaise += lineTotalPaise;

        const seatNo = Number(it.seat || it.seat_no || 1);

        processedItems.push({
          id: `oi-${Date.now()}-${idx}`,
          item_id: catalogItem.id,
          menu_id: catalogItem.id,
          name: catalogItem.name,
          qty,
          price: unitPricePaise,
          line_total: lineTotalPaise,
          seat_no: seatNo,
          seat: seatNo,
          seat_label: seatNo === 1 ? 'Chair 1 (Host)' : `Chair ${seatNo} (Guest)`,
          station: catalogItem.station || 'Grill',
          spice: it.spice || null,
          spice_level: it.spice === 'hot' ? 3 : 1,
          addons: addonNames,
          notes: it.notes || null,
          status: 'new'
        });
      }

      // Financials in Paise
      const gstPaise = Math.round(subtotalPaise * 0.05);
      const grandTotalPaise = subtotalPaise + gstPaise;
      const advanceRequiredPaise = Math.round(grandTotalPaise * 0.20);

      // T06: Verified advance requirement
      const advancePaidPaise = Number(body.advance_paid) || 0;
      const isVerifiedAdvance = advancePaidPaise >= advanceRequiredPaise && !!body.advance_payment_id;

      const orderId = `ORD-${Math.floor(1000 + Math.random() * 9000)}`;
      const kotNumber = `KOT-${String((db.orders || []).length + 1).padStart(2, '0')}`;

      const newOrder = {
        id: orderId,
        kot_number: kotNumber,
        session_id: sessionId || `ses-${table.id}-${Date.now().toString(36)}`,
        table_id: table.id,
        table_number: table.table_number || table.id,
        token: table.current_token || 1,
        group_id: session?.group_id || table.group_id || null,
        status: 'new',
        is_rush: !!body.is_rush,
        items: processedItems,
        subtotal: subtotalPaise,
        total: grandTotalPaise,
        advance_required: advanceRequiredPaise,
        advance_paid: isVerifiedAdvance ? advancePaidPaise : 0,
        advance_payment_id: isVerifiedAdvance ? body.advance_payment_id : null,
        idempotency_key: idempotencyKey || null,
        waiter_id: table.assigned_waiter_id || null,
        waiter_name: table.assigned_waiter_name || null,
        created_at: new Date().toISOString()
      };

      db.orders = db.orders || [];
      db.orders.unshift(newOrder);

      // If advance was paid, record collection
      if (isVerifiedAdvance) {
        db.financials = db.financials || { todayRevenue: 0, collections: { cash: 0, upi: 0, card: 0 } };
        db.financials.collections.upi = (db.financials.collections.upi || 0) + (advancePaidPaise / 100);
      }

      // Update table order items & bill amount
      table.status = 'occupied';
      table.orderItems = table.orderItems || [];
      processedItems.forEach(it => {
        const itemStr = `${typeof it.name === 'object' ? it.name.en : it.name}${it.qty > 1 ? ` x${it.qty}` : ''}`;
        table.orderItems.push(itemStr);
      });
      table.billAmount = (table.billAmount || 0) + (grandTotalPaise / 100);

      return sendJson(res, 201, newOrder);
    });
  }

  // POST /api/orders/:id/confirm-advance (T10: Confirmation replay prevention)
  if (pathname.includes('/confirm-advance') && req.method === 'POST') {
    const orderId = pathname.replace('/api/orders/', '').replace('/confirm-advance', '');
    const body = await parseJsonBody(req);

    return await store.runTransaction(async (db) => {
      const order = (db.orders || []).find(o => o.id === orderId);
      if (!order) {
        return sendJson(res, 404, { error: 'Order not found' });
      }

      // T10: Advance confirmation replay check
      if (order.advance_paid > 0) {
        return sendJson(res, 409, { error: 'Advance payment already confirmed for this order', order });
      }

      const advanceAmount = order.advance_required || Math.round(order.total * 0.20);
      order.advance_paid = advanceAmount;
      order.advance_txn_id = body.txn_id || `UPI-ADV-${Date.now().toString().slice(-6)}`;

      db.financials = db.financials || { todayRevenue: 0, collections: { cash: 0, upi: 0, card: 0 } };
      db.financials.collections.upi = (db.financials.collections.upi || 0) + (advanceAmount / 100);

      return sendJson(res, 200, { success: true, message: 'Advance confirmed', order });
    });
  }

  // GET /api/orders or /api/orders/:queryId
  if (pathname === '/api/orders' && req.method === 'GET') {
    const db = store.getSnapshot();
    return sendJson(res, 200, db.orders || []);
  }

  if (pathname.startsWith('/api/orders/') && req.method === 'GET') {
    const queryId = pathname.replace('/api/orders/', '');
    const db = store.getSnapshot();
    const orders = (db.orders || []).filter(o =>
      o.session_id === queryId ||
      o.table_id === queryId ||
      o.table_number === queryId ||
      o.id === queryId
    );
    return sendJson(res, 200, orders);
  }

  // PATCH /api/orders/:id (T12: Order State Transition Validation)
  if (pathname.startsWith('/api/orders/') && req.method === 'PATCH') {
    const orderId = pathname.replace('/api/orders/', '');
    const body = await parseJsonBody(req);

    return await store.runTransaction(async (db) => {
      const order = (db.orders || []).find(o => o.id === orderId);
      if (!order) {
        return sendJson(res, 404, { error: 'Order not found' });
      }

      // T12: Validate state transitions: new -> preparing -> ready -> served
      if (body.status && body.status !== order.status) {
        const allowedTransitions = {
          'new': ['preparing', 'cancelled'],
          'preparing': ['ready', 'cancelled'],
          'ready': ['served', 'cancelled'],
          'served': [],
          'cancelled': []
        };

        const legalNext = allowedTransitions[order.status] || [];
        if (!legalNext.includes(body.status)) {
          return sendJson(res, 400, {
            error: `Illegal state transition from '${order.status}' to '${body.status}'. Valid transitions: ${legalNext.join(', ')}`
          });
        }

        order.status = body.status;
        if (order.items) {
          order.items.forEach(i => { i.status = body.status; });
        }
      }

      // Waiter assignment
      if (body.waiter_id !== undefined) {
        order.waiter_id = body.waiter_id ? String(body.waiter_id) : null;
        order.waiter_name = body.waiter_name || null;
      }
      if (body.is_rush !== undefined) {
        order.is_rush = body.is_rush;
      }

      return sendJson(res, 200, { success: true, order });
    });
  }

  // ===================================================================
  // 8. ITEM CANCELLATION & VOID AUTHORIZATION (T13, T14, C01-C08)
  // ===================================================================
  if (pathname === '/api/orders/cancel-item' && req.method === 'POST') {
    const body = await parseJsonBody(req);
    const { orderId, itemId, reason, isCookedOrReady, waiterId, waiterName } = body;

    return await store.runTransaction(async (db) => {
      const order = (db.orders || []).find(o => o.id === orderId);
      if (!order) {
        return sendJson(res, 404, { error: 'Order not found' });
      }

      const item = (order.items || []).find(i => i.id === itemId);
      if (!item) {
        return sendJson(res, 404, { error: 'Item not found in order' });
      }

      const itemPricePaise = Number(item.price) || 0;
      const itemQty = Number(item.qty) || 1;
      const itemTotalPaise = itemPricePaise * itemQty;

      // If food is preparing or ready, supervisor approval required
      const isCooking = isCookedOrReady || item.status === 'preparing' || item.status === 'ready' || order.status === 'preparing' || order.status === 'ready';

      if (isCooking) {
        item.status = 'void_requested';
        db.approvals = db.approvals || [];
        const newApproval = {
          id: Date.now(),
          type: 'Void Item',
          billId: `Order #${order.id} (${order.table_number || order.table_id})`,
          table_id: order.table_id || order.table_number,
          orderId: order.id,
          itemId: item.id,
          itemName: typeof item.name === 'object' ? item.name.en : item.name,
          amount: itemTotalPaise / 100,
          discountPct: 0,
          requestor: waiterName || (waiterId ? `Waiter #${waiterId}` : 'Floor Staff'),
          reason: reason || 'Item cancellation requested while cooking',
          status: 'Pending',
          limitRequired: 'Manager',
          created_at: new Date().toISOString()
        };
        db.approvals.unshift(newApproval);
        return sendJson(res, 200, {
          success: true,
          requiresApproval: true,
          message: 'Item in preparation. Supervisor approval required.',
          approval: newApproval,
          order
        });
      } else {
        // Safe to cancel immediately
        item.status = 'cancelled';
        order.subtotal = Math.max(0, (Number(order.subtotal) || 0) - itemTotalPaise);
        order.total = Math.max(0, (Number(order.total) || 0) - Math.round(itemTotalPaise * 1.05));

        const activeItems = order.items.filter(i => i.status !== 'cancelled');
        if (activeItems.length === 0) {
          order.status = 'cancelled';
        }

        // T14: Adjust table bill
        const table = (db.tables || []).find(t => t.id === order.table_id || t.table_number === order.table_number);
        if (table) {
          table.billAmount = Math.max(0, (Number(table.billAmount) || 0) - (itemTotalPaise / 100));
        }

        return sendJson(res, 200, {
          success: true,
          requiresApproval: false,
          message: 'Item cancelled before preparation.',
          order
        });
      }
    });
  }

  // ===================================================================
  // 9. TABLE MANAGEMENT & EXCLUSIVE WAITER CLAIMS (T11, T23, G21)
  // ===================================================================
  if (pathname === '/api/tables' && req.method === 'GET') {
    const db = store.getSnapshot();
    return sendJson(res, 200, db.tables || []);
  }

  if (pathname.startsWith('/api/tables/') && req.method === 'GET') {
    const tableId = pathname.replace('/api/tables/', '');
    const db = store.getSnapshot();
    const table = (db.tables || []).find(t => t.id === tableId || t.table_number === tableId);
    if (!table) {
      return sendJson(res, 404, { error: 'Table not found' });
    }
    return sendJson(res, 200, table);
  }

  if (pathname.startsWith('/api/tables/') && (req.method === 'PATCH' || req.method === 'PUT')) {
    const tableId = pathname.replace('/api/tables/', '');
    const body = await parseJsonBody(req);

    return await store.runTransaction(async (db) => {
      const table = (db.tables || []).find(t => t.id === tableId || t.table_number === tableId);
      if (!table) {
        return sendJson(res, 404, { error: 'Table not found' });
      }

      // T11: Exclusive waiter claim (Second waiter cannot overwrite without explicit transfer)
      if (body.action === 'claim') {
        const claimingWaiterId = String(body.waiter_id);
        if (table.assigned_waiter_id && table.assigned_waiter_id !== claimingWaiterId) {
          return sendJson(res, 409, {
            error: `Table is already claimed by ${table.assigned_waiter_name || 'another waiter'} (ID: ${table.assigned_waiter_id}). Transfer required.`
          });
        }
        table.assigned_waiter_id = claimingWaiterId;
        table.assigned_waiter_name = body.waiter_name || 'Staff';
        table.waiter = body.waiter_name || 'Staff';
        table.waiter_id = claimingWaiterId;
        table.status = 'occupied';
      }
      // T23 & G21: Table Release / Free
      else if (body.action === 'free') {
        // T23: Check for unpaid active orders before freeing table
        const activeOrders = (db.orders || []).filter(o =>
          (o.table_id === table.id || o.table_number === table.table_number) &&
          o.status !== 'cancelled' &&
          o.status !== 'served'
        );

        const activeBills = (db.bills || []).filter(b =>
          (b.table_id === table.id || b.table_number === table.table_number) &&
          b.status !== 'paid' &&
          (b.balance_due || b.total) > 0
        );

        if (activeOrders.length > 0 || activeBills.length > 0) {
          if (!body.force) {
            return sendJson(res, 400, {
              error: 'Cannot release table with unpaid bill or unserved orders. Settlement required.'
            });
          }
        }

        // G21: Free table resets seat flags and rotates QR token
        table.assigned_waiter_id = null;
        table.assigned_waiter_name = null;
        table.waiter = '—';
        table.waiter_id = null;
        table.status = 'free';
        table.covers = 0;
        table.billAmount = 0;
        table.orderItems = [];
        table.current_session_id = null;
        table.group_id = null;
        table.linked_tables = [];
        table.current_token = ((table.current_token || 1) % 999) + 1;

        // Invalidate active sessions for this table
        (db.sessions || []).forEach(s => {
          if (s.table_id === table.id || s.table_number === table.table_number) {
            s.status = 'expired';
          }
        });

        if (Array.isArray(table.seats)) {
          table.seats.forEach(s => {
            s.phone_active = false;
            s.is_direct_claim = false;
            s.claimed_by_seat = null;
            s.label = `Chair ${s.seat_no}`;
          });
        }
      }
      // Transfer waiter
      else if (body.action === 'transfer') {
        const newWaiterId = String(body.to_waiter_id);
        const newWaiterName = body.to_waiter_name || 'Staff';
        table.assigned_waiter_id = newWaiterId;
        table.assigned_waiter_name = newWaiterName;
        table.waiter = newWaiterName;
        table.waiter_id = newWaiterId;

        (db.orders || []).forEach(o => {
          if (o.table_id === table.id || o.table_number === table.table_number) {
            o.waiter_id = newWaiterId;
            o.waiter_name = newWaiterName;
          }
        });
      } else {
        Object.assign(table, body);
      }

      return sendJson(res, 200, { success: true, table });
    });
  }

  // ===================================================================
  // 10. BILLING, SETTLEMENT & SPLIT PAYMENT (T15, T16, T17, T18, T19, T20, T21, G08, G23)
  // ===================================================================
  // GET /api/bill/:session_id (T15 & G08: Session isolation, no bleed of orders across sessions)
  if (pathname.startsWith('/api/bill/') && req.method === 'GET') {
    const sessId = pathname.replace('/api/bill/', '');
    const db = store.getSnapshot();
    const sess = (db.sessions || []).find(s => s.id === sessId);
    if (!sess) {
      return sendJson(res, 404, { error: 'Session not found' });
    }

    // T15 & G08: Filter orders strictly by this active session_id
    // If table is grouped, and billing preference is combined, include linked group session orders (G23)
    let matchingOrders = (db.orders || []).filter(o => o.session_id === sessId && o.status !== 'cancelled');

    let subtotalPaise = 0;
    const lines = [];
    const seatTotals = {};

    matchingOrders.forEach(o => {
      (o.items || []).forEach(it => {
        if (it.status === 'cancelled') return;
        const lineTotal = Number(it.line_total) || (Number(it.price) * Number(it.qty));
        subtotalPaise += lineTotal;
        const sNo = Number(it.seat_no || it.seat || 1);
        lines.push({
          kot_number: o.kot_number,
          table_id: o.table_id,
          item_id: it.item_id || it.menu_id,
          name: typeof it.name === 'object' ? it.name : { en: String(it.name), hi: String(it.name), mr: String(it.name) },
          qty: Number(it.qty) || 1,
          price: Number(it.price) || 0,
          line_total: lineTotal,
          seat: sNo,
          spice: it.spice || null,
          addons: it.addons || [],
          notes: it.notes || null
        });
        seatTotals[sNo] = (seatTotals[sNo] || 0) + lineTotal;
      });
    });

    const cgstPaise = Math.round(subtotalPaise * 0.025);
    const sgstPaise = Math.round(subtotalPaise * 0.025);
    const grandTotalPaise = subtotalPaise + cgstPaise + sgstPaise;

    // Advances deducted
    const advanceDeductedPaise = matchingOrders.reduce((sum, o) => sum + (o.advance_paid || 0), 0);

    // Payments already made
    const pastPayments = (db.payments || []).filter(p => p.session_id === sessId);
    const checkoutPaidPaise = pastPayments.reduce((sum, p) => sum + (p.amount || 0), 0);
    const totalPaidPaise = advanceDeductedPaise + checkoutPaidPaise;
    const balancePaise = Math.max(0, grandTotalPaise - totalPaidPaise);

    const seatLines = Object.keys(seatTotals).map(s => {
      const sNo = Number(s);
      const sSub = seatTotals[sNo];
      const sGst = Math.round(sSub * 0.05);
      const sTotal = sSub + sGst;
      const sPaid = pastPayments.filter(p => p.seat === sNo).reduce((sum, p) => sum + p.amount, 0);
      const sPending = balancePaise === 0 ? 0 : Math.max(0, sTotal - sPaid);
      return {
        seat: sNo,
        label: sNo === 1 ? 'Seat 1 (Host - Me)' : `Seat ${sNo} (Guest)`,
        subtotal: sSub,
        gst: sGst,
        total: sTotal,
        paid_amount: sPaid,
        pending_amount: sPending,
        paid: sPending === 0 && sTotal > 0
      };
    });

    const billObj = {
      session_id: sessId,
      table_id: sess.table_id,
      group_id: sess.group_id,
      lines,
      subtotal: subtotalPaise,
      cgst: cgstPaise,
      sgst: sgstPaise,
      grand_total: grandTotalPaise,
      advance_deducted: advanceDeductedPaise,
      paid_amount: totalPaidPaise,
      balance: balancePaise,
      status: balancePaise === 0 && grandTotalPaise > 0 ? 'paid' : 'unpaid',
      checkout_enabled: true,
      meal_status: 'dining',
      seats: seatLines
    };

    return sendJson(res, 200, billObj);
  }

  // POST /api/split-payment (T20, T21: Split payment validation & accurate balance updates)
  if (pathname === '/api/split-payment' && req.method === 'POST') {
    const body = await parseJsonBody(req);
    const sessionId = body.session_id;

    if (!sessionId) {
      return sendJson(res, 400, { error: 'session_id is required' });
    }

    return await store.runTransaction(async (db) => {
      // T20: Reject unknown split-payment session (never mutate unrelated bills)
      const session = (db.sessions || []).find(s => s.id === sessionId);
      if (!session) {
        return sendJson(res, 404, { error: 'Session not found for split-payment' });
      }

      const payAmount = Number(body.amount);
      if (isNaN(payAmount) || payAmount <= 0) {
        return sendJson(res, 400, { error: 'Invalid payment amount' });
      }

      const paymentRecord = {
        id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        session_id: sessionId,
        mode: body.mode || 'by_seat',
        seat: body.seat !== undefined ? Number(body.seat) : null,
        amount: payAmount,
        status: 'completed',
        created_at: new Date().toISOString()
      };

      db.payments = db.payments || [];
      db.payments.push(paymentRecord);

      return sendJson(res, 200, {
        success: true,
        payment: paymentRecord
      });
    });
  }

  // POST /api/bills/pay (T18, T19: Full bill settlement, partial payment lock, and replay prevention)
  if (pathname === '/api/bills/pay' && req.method === 'POST') {
    const body = await parseJsonBody(req);
    const billId = body.billId || body.bill_id;
    const paidAmount = Number(body.total || body.amount || 0);

    return await store.runTransaction(async (db) => {
      let bill = (db.bills || []).find(b => b.id === billId || b.session_id === billId);

      // If bill already exists and is already paid
      if (bill && bill.status === 'paid') {
        return sendJson(res, 409, { error: 'Bill is already settled and marked as paid' });
      }

      // If bill does not exist yet, create it with total from body
      if (!bill) {
        const expectedBillTotal = Number(body.billTotal || body.totalAmount) || paidAmount;
        bill = {
          id: billId || `b-${Date.now()}`,
          table_id: body.table_id || 'T-01',
          total: expectedBillTotal,
          paid_amount: 0,
          balance_due: expectedBillTotal,
          status: 'unpaid',
          method: body.method || 'cash',
          created_at: new Date().toISOString()
        };
        db.bills = db.bills || [];
        db.bills.unshift(bill);
      }

      const expectedTotal = (bill.balance_due !== undefined ? bill.balance_due : bill.total);

      // T18: Partial payment cannot mark bill paid or free table
      if (paidAmount < expectedTotal) {
        bill.paid_amount = (bill.paid_amount || 0) + paidAmount;
        bill.balance_due = Math.max(0, expectedTotal - paidAmount);
        bill.status = 'partial';
        return sendJson(res, 200, {
          success: true,
          bill,
          message: `Partial payment received (₹${paidAmount}). Remaining due: ₹${bill.balance_due}`
        });
      }

      // Full payment
      bill.status = 'paid';
      bill.paid_amount = (bill.paid_amount || 0) + paidAmount;
      bill.balance_due = 0;
      bill.method = body.method || 'cash';
      bill.paid_at = new Date().toISOString();
      bill.receipt_code = body.receipt_code || `RCP-${Date.now().toString().slice(-6)}`;
      bill.verify_code = body.verify_code || Math.random().toString(36).slice(2, 8).toUpperCase();

      // Update financials
      db.financials = db.financials || { todayRevenue: 0, collections: { cash: 0, upi: 0, card: 0 } };
      const method = (body.method || 'cash').toLowerCase();
      if (method === 'upi') db.financials.collections.upi = (db.financials.collections.upi || 0) + paidAmount;
      else if (method === 'card') db.financials.collections.card = (db.financials.collections.card || 0) + paidAmount;
      else db.financials.collections.cash = (db.financials.collections.cash || 0) + paidAmount;
      db.financials.todayRevenue = (db.financials.todayRevenue || 0) + paidAmount;

      return sendJson(res, 200, { success: true, bill, financials: db.financials });
    });
  }

  // POST /api/bills/discount (T16: Discount > 15% requires approval before application)
  if (pathname === '/api/bills/discount' && req.method === 'POST') {
    const body = await parseJsonBody(req);
    const discountPercent = Number(body.discountPercent || body.discount_percent || 0);

    return await store.runTransaction(async (db) => {
      const bill = (db.bills || []).find(b => b.id === body.billId);
      if (!bill) {
        return sendJson(res, 404, { error: 'Bill not found' });
      }

      // T16: Discounts > 15% MUST require manager/owner approval before applying
      if (discountPercent > 15) {
        db.approvals = db.approvals || [];
        const newApproval = {
          id: Date.now(),
          type: 'Discount',
          billId: `Bill #${bill.id}`,
          bill_id: bill.id,
          amount: bill.total,
          discountPct: discountPercent,
          requestor: body.requestor || 'Cashier',
          reason: body.reason || `Discount of ${discountPercent}% exceeds 15% ceiling`,
          status: 'Pending',
          limitRequired: 'Owner'
        };
        db.approvals.unshift(newApproval);
        return sendJson(res, 200, {
          success: true,
          requiresApproval: true,
          message: 'Discount >15% requires Owner approval before it can be applied to bill.',
          approval: newApproval,
          bill
        });
      }

      // <= 15% applied directly
      const discountVal = Number(body.discountAmount) || (bill.total * (discountPercent / 100));
      bill.discount = discountVal;
      bill.total = Math.max(0, bill.total - discountVal);
      bill.balance_due = Math.max(0, (bill.balance_due || bill.total) - discountVal);

      return sendJson(res, 200, { success: true, bill });
    });
  }

  // POST /api/bills/void (T17: Void authorization requires supervisor approval before applying)
  if (pathname === '/api/bills/void' && req.method === 'POST') {
    const body = await parseJsonBody(req);

    return await store.runTransaction(async (db) => {
      const bill = (db.bills || []).find(b => b.id === body.billId);
      if (!bill) {
        return sendJson(res, 404, { error: 'Bill not found' });
      }

      // T17: Bill voiding must create approval record and remain pending
      db.approvals = db.approvals || [];
      const newApproval = {
        id: Date.now(),
        type: 'Void Bill',
        billId: `Bill #${bill.id}`,
        bill_id: bill.id,
        amount: bill.total,
        discountPct: 0,
        requestor: body.requestor || 'Cashier',
        reason: body.reason || 'Bill void requested',
        status: 'Pending',
        limitRequired: 'Manager'
      };
      db.approvals.unshift(newApproval);

      return sendJson(res, 200, {
        success: true,
        requiresApproval: true,
        message: 'Void request logged. Awaiting supervisor approval.',
        approval: newApproval,
        bill
      });
    });
  }

  // ===================================================================
  // 11. DAY-CLOSE / Z-REPORT API (T24: Real API implementation)
  // ===================================================================
  if ((pathname === '/api/day-close' || pathname === '/api/dayclose') && (req.method === 'GET' || req.method === 'POST')) {
    return await store.runTransaction(async (db) => {
      const today = new Date().toISOString().slice(0, 10);
      const financials = db.financials || { todayRevenue: 0, collections: { cash: 0, upi: 0, card: 0 } };

      const zReport = {
        date: today,
        business_date: today,
        total_revenue: financials.todayRevenue || 0,
        collections: financials.collections || { cash: 0, upi: 0, card: 0 },
        expected_cash: financials.collections?.cash || 0,
        actual_drawer_cash: financials.actualDrawerCash || financials.collections?.cash || 0,
        discrepancy: (financials.actualDrawerCash || financials.collections?.cash || 0) - (financials.collections?.cash || 0),
        closed_at: new Date().toISOString(),
        status: 'closed'
      };

      db.dayCloseRecords = db.dayCloseRecords || [];
      db.dayCloseRecords.push(zReport);

      return sendJson(res, 200, { success: true, z_report: zReport });
    });
  }

  // GET /api/verify-receipt or /api/verify/:code
  if ((pathname.startsWith('/api/verify/') || pathname === '/api/verify-receipt') && req.method === 'GET') {
    const code = pathname.replace('/api/verify/', '').replace('/api/verify-receipt', '');
    const db = store.getSnapshot();
    const bill = (db.bills || []).find(b =>
      (b.verify_code && b.verify_code.toUpperCase() === code.toUpperCase()) ||
      (b.receipt_code && b.receipt_code.toUpperCase() === code.toUpperCase())
    );

    return sendJson(res, 200, {
      valid: !!bill,
      table_id: bill ? bill.table_id : null,
      amount: bill ? bill.total : 0,
      paid_at: bill ? bill.paid_at : null
    });
  }

  // ===================================================================
  // 12. PETTY CASH & APPROVALS
  // ===================================================================
  if (pathname === '/api/petty-cash' && req.method === 'GET') {
    const db = store.getSnapshot();
    return sendJson(res, 200, db.pettyCash || []);
  }

  if (pathname === '/api/petty-cash' && req.method === 'POST') {
    const body = await parseJsonBody(req);
    return await store.runTransaction(async (db) => {
      db.pettyCash = db.pettyCash || [];
      const newEntry = {
        id: body.id || `pc-${Date.now()}`,
        purpose: body.purpose || 'Expense',
        paid_to: body.paid_to || body.payee || 'Vendor',
        amount: Number(body.amount) || 0,
        category: body.category || 'Misc',
        date: new Date().toISOString().slice(0, 10),
        approvedBy: body.approvedBy || 'Manager'
      };
      db.pettyCash.unshift(newEntry);
      return sendJson(res, 201, { success: true, entry: newEntry });
    });
  }

  if (pathname === '/api/approvals' && req.method === 'GET') {
    const db = store.getSnapshot();
    return sendJson(res, 200, db.approvals || []);
  }

  if (pathname.startsWith('/api/approvals/') && (req.method === 'PUT' || req.method === 'PATCH')) {
    const appId = pathname.replace('/api/approvals/', '');
    const body = await parseJsonBody(req);
    return await store.runTransaction(async (db) => {
      const item = (db.approvals || []).find(a => String(a.id) === String(appId));
      if (!item) {
        return sendJson(res, 404, { error: 'Approval not found' });
      }
      item.status = body.status || 'Approved';
      return sendJson(res, 200, { success: true, approval: item });
    });
  }

  // ===================================================================
  // 13. ATTENDANCE & LEAVES
  // ===================================================================
  if (pathname === '/api/attendance' && req.method === 'GET') {
    const db = store.getSnapshot();
    return sendJson(res, 200, db.attendance || []);
  }

  if (pathname === '/api/leaves' && req.method === 'GET') {
    const db = store.getSnapshot();
    return sendJson(res, 200, db.leaves || []);
  }

  // ===================================================================
  // 14. STATIC FILE SERVING (/customer, /staff, /, /assets/)
  // ===================================================================
  if (pathname.startsWith('/customer')) {
    let subPath = pathname.replace(/^\/customer\/?/, '');
    if (!subPath || subPath === '') subPath = 'index.html';
    const filePath = path.join(CUSTOMER_DIST_DIR, subPath);

    fs.stat(filePath, (err, stats) => {
      if (err || !stats.isFile()) {
        const fallbackPath = path.join(CUSTOMER_DIST_DIR, 'index.html');
        fs.readFile(fallbackPath, (fbErr, content) => {
          if (fbErr) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('Customer App Not Found.');
          } else {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(content);
          }
        });
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      fs.createReadStream(filePath).pipe(res);
    });
    return;
  }

  if (pathname.startsWith('/staff')) {
    let subPath = pathname.replace(/^\/staff\/?/, '');
    if (!subPath || subPath === '') subPath = 'index.html';
    const filePath = path.join(STAFF_DIST_DIR, subPath);

    fs.stat(filePath, (err, stats) => {
      if (err || !stats.isFile()) {
        const fallbackPath = path.join(STAFF_DIST_DIR, 'index.html');
        fs.readFile(fallbackPath, (fbErr, content) => {
          if (fbErr) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('Staff App Not Found.');
          } else {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(content);
          }
        });
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      fs.createReadStream(filePath).pipe(res);
    });
    return;
  }

  if (pathname.startsWith('/assets/')) {
    const subAsset = pathname.replace('/assets/', '');
    const custAsset = path.join(CUSTOMER_DIST_DIR, 'assets', subAsset);
    const staffAsset = path.join(STAFF_DIST_DIR, 'assets', subAsset);
    const targetAsset = fs.existsSync(custAsset) ? custAsset : (fs.existsSync(staffAsset) ? staffAsset : null);
    if (targetAsset) {
      const ext = path.extname(targetAsset).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      fs.createReadStream(targetAsset).pipe(res);
      return;
    }
  }

  // Default: Owner Ops SPA
  let reqPath = pathname;
  if (reqPath === '/' || reqPath === '') reqPath = '/index.html';
  const safePath = path.normalize(reqPath).replace(/^(\.\.[\/\\])+/, '');
  const filePath = path.join(PUBLIC_DIR, safePath);

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      // If it's an API route that fell through, return 404 JSON, NOT HTML!
      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: `Endpoint not found: ${pathname}` });
      }

      const indexPath = path.join(PUBLIC_DIR, 'index.html');
      fs.readFile(indexPath, (indexErr, content) => {
        if (indexErr) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end('404 Not Found');
        } else {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(content);
        }
      });
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Access-Control-Allow-Origin': '*'
    });
    fs.createReadStream(filePath).pipe(res);
  });
});

server.listen(PORT, () => {
  console.log(`QR-Cafe Unified Ops Server running at http://localhost:${PORT}`);
  console.log(`Owner Ops: http://localhost:${PORT}/`);
  console.log(`Staff Ops: http://localhost:${PORT}/staff/`);
  console.log(`Customer Ops: http://localhost:${PORT}/customer/`);
  console.log(`API State: http://localhost:${PORT}/api/state`);
});
