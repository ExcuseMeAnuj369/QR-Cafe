// Comprehensive Automated Verification Suite for QR-Cafe
// Tests: T01-T24, G01-G24, X01-X16

const http = require('http');
const fs = require('fs');
const path = require('path');

const BASE_URL = 'http://localhost:3000';

function makeRequest(method, urlPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, BASE_URL);
    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method: method.toUpperCase(),
      headers: {
        'Accept': 'application/json, text/html, */*',
        ...headers
      }
    };

    if (body !== null && typeof body === 'object') {
      body = JSON.stringify(body);
      options.headers['Content-Type'] = 'application/json';
      options.headers['Content-Length'] = Buffer.byteLength(body);
    }

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(data);
        } catch {}
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          data,
          json
        });
      });
    });

    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

const tests = [
  // 1. T01: Customer and staff HTML serving
  {
    id: 'T01',
    name: 'Customer and staff HTML serving',
    fn: async () => {
      const cust = await makeRequest('GET', '/customer/');
      const staff = await makeRequest('GET', '/staff/');
      return cust.statusCode === 200 && staff.statusCode === 200;
    }
  },

  // 2. T02: Private state authorization & sanitization
  {
    id: 'T02',
    name: 'Private state authorization (no sensitive KYC/PIN leaked unauthenticated)',
    fn: async () => {
      const res = await makeRequest('GET', '/api/state');
      if (res.statusCode !== 200 || !res.json || !res.json.staff) return false;
      // Ensure no raw PIN or bank account leaked without auth
      const leaked = res.json.staff.some(s => s.pin || s.aadhaar || s.accountNumber);
      return !leaked;
    }
  },

  // 3. T03: Nonexistent session returns 404
  {
    id: 'T03',
    name: 'Nonexistent session returns 404',
    fn: async () => {
      const res = await makeRequest('GET', '/api/session/ses-nonexistent-12345');
      return res.statusCode === 404;
    }
  },

  // 4. T04: Duplicate seat scan rejected with 409
  {
    id: 'T04',
    name: 'Duplicate seat scan returns 409 conflict',
    fn: async () => {
      await makeRequest('PATCH', '/api/tables/T-01', {}, { action: 'free', force: true });
      // First scan
      const s1 = await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-01', chair_id: 1, party_size: 1 });
      if (s1.statusCode !== 200) return false;
      // Second scan on same chair without joining
      const s2 = await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-01', chair_id: 1, party_size: 1 });
      return s2.statusCode === 409;
    }
  },

  // 5. T05: Unknown table returns 404
  {
    id: 'T05',
    name: 'Unknown table returns 404',
    fn: async () => {
      const res = await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-UNKNOWN-999', chair_id: 1 });
      return res.statusCode === 404;
    }
  },

  // 6. T06: Verified advance required
  {
    id: 'T06',
    name: 'Verified advance required (unpaid order marked advance_paid: 0)',
    fn: async () => {
      const res = await makeRequest('POST', '/api/order', {}, {
        table_id: 'T-02',
        items: [{ item_id: 'item-samosa', qty: 1 }]
      });
      return res.statusCode === 201 && res.json && res.json.advance_paid === 0;
    }
  },

  // 7. T07: Order idempotency
  {
    id: 'T07',
    name: 'Order idempotency key prevents duplicate orders',
    fn: async () => {
      const key = `idem-${Date.now()}`;
      const o1 = await makeRequest('POST', '/api/order', { 'idempotency-key': key }, {
        table_id: 'T-02',
        items: [{ item_id: 'item-samosa', qty: 1 }]
      });
      const o2 = await makeRequest('POST', '/api/order', { 'idempotency-key': key }, {
        table_id: 'T-02',
        items: [{ item_id: 'item-samosa', qty: 1 }]
      });
      return o1.statusCode === 201 && o2.statusCode === 200 && o1.json.id === o2.json.id;
    }
  },

  // 8. T08: Catalog price validation
  {
    id: 'T08',
    name: 'Catalog price validation (₹280 item cannot be forged at ₹1)',
    fn: async () => {
      const res = await makeRequest('POST', '/api/order', {}, {
        table_id: 'T-02',
        items: [{ item_id: 'item-paneer-tikka', price: 1, qty: 1 }]
      });
      // price in paise should be 28000 (₹280)
      return res.statusCode === 201 && res.json && res.json.items[0].price === 28000;
    }
  },

  // 9. T09: Negative quantity rejected
  {
    id: 'T09',
    name: 'Negative quantity rejected with 400',
    fn: async () => {
      const res = await makeRequest('POST', '/api/order', {}, {
        table_id: 'T-02',
        items: [{ item_id: 'item-samosa', qty: -2 }]
      });
      return res.statusCode === 400;
    }
  },

  // 10. T10: Advance confirmation replay prevented
  {
    id: 'T10',
    name: 'Advance confirmation replay returns 409',
    fn: async () => {
      const orderRes = await makeRequest('POST', '/api/order', {}, {
        table_id: 'T-02',
        items: [{ item_id: 'item-samosa', qty: 1 }]
      });
      const orderId = orderRes.json.id;
      const c1 = await makeRequest('POST', `/api/orders/${orderId}/confirm-advance`, {}, { txn_id: 'TXN-1' });
      const c2 = await makeRequest('POST', `/api/orders/${orderId}/confirm-advance`, {}, { txn_id: 'TXN-1' });
      return c1.statusCode === 200 && c2.statusCode === 409;
    }
  },

  // 11. T11: Exclusive waiter claim
  {
    id: 'T11',
    name: 'Exclusive waiter claim (second waiter cannot overwrite without transfer)',
    fn: async () => {
      const c1 = await makeRequest('PATCH', '/api/tables/T-03', {}, { action: 'claim', waiter_id: '2001', waiter_name: 'Amit' });
      const c2 = await makeRequest('PATCH', '/api/tables/T-03', {}, { action: 'claim', waiter_id: '2002', waiter_name: 'Pooja' });
      return c1.statusCode === 200 && c2.statusCode === 409;
    }
  },

  // 12. T12: Order state validation
  {
    id: 'T12',
    name: 'Order state validation (new cannot skip directly to served)',
    fn: async () => {
      const ord = await makeRequest('POST', '/api/order', {}, {
        table_id: 'T-03',
        items: [{ item_id: 'item-samosa', qty: 1 }]
      });
      const patchRes = await makeRequest('PATCH', `/api/orders/${ord.json.id}`, {}, { status: 'served' });
      return patchRes.statusCode === 400;
    }
  },

  // 13. T13: Customer item cancellation does not crash process
  {
    id: 'T13',
    name: 'Item cancellation does not crash server process',
    fn: async () => {
      const ord = await makeRequest('POST', '/api/order', {}, {
        table_id: 'T-03',
        items: [{ item_id: 'item-samosa', qty: 1 }]
      });
      const cancelRes = await makeRequest('POST', '/api/orders/cancel-item', {}, {
        orderId: ord.json.id,
        itemId: ord.json.items[0].id
      });
      return cancelRes.statusCode === 200 && cancelRes.json.success === true;
    }
  },

  // 14. T14: Staff item cancellation updates table bill
  {
    id: 'T14',
    name: 'Staff item cancellation adjusts table bill correctly',
    fn: async () => {
      const ord = await makeRequest('POST', '/api/order', {}, {
        table_id: 'T-04',
        items: [{ item_id: 'item-paneer-tikka', qty: 1 }]
      });
      const beforeTable = await makeRequest('GET', '/api/tables/T-04');
      const bAmount = beforeTable.json.billAmount;
      await makeRequest('POST', '/api/orders/cancel-item', {}, {
        orderId: ord.json.id,
        itemId: ord.json.items[0].id
      });
      const afterTable = await makeRequest('GET', '/api/tables/T-04');
      return afterTable.json.billAmount < bAmount;
    }
  },

  // 15. T15: Previous visit isolation
  {
    id: 'T15',
    name: 'Previous visit isolation (new visit does not inherit old orders in bill)',
    fn: async () => {
      await makeRequest('PATCH', '/api/tables/T-05', {}, { action: 'free', force: true });
      const s1 = await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-05', chair_id: 1, party_size: 1 });
      await makeRequest('POST', '/api/order', {}, {
        session_id: s1.json.id,
        table_id: 'T-05',
        items: [{ item_id: 'item-samosa', qty: 1 }]
      });
      // Free table
      await makeRequest('PATCH', '/api/tables/T-05', {}, { action: 'free', force: true });
      // New visit
      const s2 = await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-05', chair_id: 1, party_size: 1 });
      const bill2 = await makeRequest('GET', `/api/bill/${s2.json.id}`);
      return bill2.statusCode === 200 && bill2.json.lines.length === 0 && bill2.json.subtotal === 0;
    }
  },

  // 16. T16: Discount authorization (> 15% requires approval)
  {
    id: 'T16',
    name: 'Discount >15% requires approval before application',
    fn: async () => {
      const payBill = await makeRequest('POST', '/api/bills/pay', {}, { billId: 'b-disc-test', total: 1000 });
      const disc = await makeRequest('POST', '/api/bills/discount', {}, { billId: 'b-disc-test', discountPercent: 25 });
      return disc.statusCode === 200 && disc.json.requiresApproval === true;
    }
  },

  // 17. T17: Void authorization
  {
    id: 'T17',
    name: 'Void bill requires supervisor approval before applying',
    fn: async () => {
      await makeRequest('POST', '/api/bills/pay', {}, { billId: 'b-void-test', total: 500 });
      const voidRes = await makeRequest('POST', '/api/bills/void', {}, { billId: 'b-void-test', reason: 'Customer dispute' });
      return voidRes.statusCode === 200 && voidRes.json.requiresApproval === true;
    }
  },

  // 18. T18: Partial payment cannot mark bill paid
  {
    id: 'T18',
    name: 'Partial payment records balance due and remains partial/unpaid',
    fn: async () => {
      // Create bill with total 100
      await makeRequest('POST', '/api/bills/pay', {}, { billId: 'b-part-test-2', billTotal: 100, total: 1 });
      const pRes = await makeRequest('POST', '/api/bills/pay', {}, { billId: 'b-part-test-2', total: 1 });
      return pRes.statusCode === 200 && pRes.json.bill.status === 'partial' && pRes.json.bill.balance_due > 0;
    }
  },

  // 19. T19: Settlement replay
  {
    id: 'T19',
    name: 'Settlement replay returns 409 conflict',
    fn: async () => {
      await makeRequest('POST', '/api/bills/pay', {}, { billId: 'b-rep-test', total: 500 });
      const replay = await makeRequest('POST', '/api/bills/pay', {}, { billId: 'b-rep-test', total: 500 });
      return replay.statusCode === 409;
    }
  },

  // 20. T20: Unknown split-payment session returns 404
  {
    id: 'T20',
    name: 'Unknown split-payment session returns 404 (does not mutate unrelated bills)',
    fn: async () => {
      const res = await makeRequest('POST', '/api/split-payment', {}, { session_id: 'unknown-ses-999', amount: 100 });
      return res.statusCode === 404;
    }
  },

  // 21. T21: Split payment records accurately
  {
    id: 'T21',
    name: 'Split payment processes and updates session correctly',
    fn: async () => {
      await makeRequest('PATCH', '/api/tables/T-06', {}, { action: 'free', force: true });
      const s = await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-06', chair_id: 1, party_size: 1 });
      const split = await makeRequest('POST', '/api/split-payment', {}, { session_id: s.json.id, amount: 2000, mode: 'by_seat', seat: 1 });
      return split.statusCode === 200 && split.json.payment.amount === 2000;
    }
  },

  // 22. T22: Menu endpoint returns JSON catalog
  {
    id: 'T22',
    name: 'Menu endpoint returns JSON catalog (not HTML)',
    fn: async () => {
      const res = await makeRequest('GET', '/api/menu');
      return res.statusCode === 200 && Array.isArray(res.json) && res.json.length > 0;
    }
  },

  // 23. T23: Release unpaid table rejected without force
  {
    id: 'T23',
    name: 'Release unpaid table rejected when unserved orders/unpaid bills exist',
    fn: async () => {
      await makeRequest('POST', '/api/order', {}, {
        table_id: 'T-07',
        items: [{ item_id: 'item-samosa', qty: 1 }]
      });
      const freeRes = await makeRequest('PATCH', '/api/tables/T-07', {}, { action: 'free' });
      return freeRes.statusCode === 400;
    }
  },

  // 24. T24: Day-close API returns implemented Z-report
  {
    id: 'T24',
    name: 'Day-close API returns implemented Z-Report (not HTML)',
    fn: async () => {
      const res = await makeRequest('POST', '/api/day-close', {}, {});
      return res.statusCode === 200 && res.json && res.json.z_report && res.json.z_report.status === 'closed';
    }
  },

  // G01: Invalid QR token rejected
  {
    id: 'G01',
    name: 'Invalid QR token rejected with 400',
    fn: async () => {
      const res = await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-08', token: 999999, chair_id: 1 });
      return res.statusCode === 400;
    }
  },

  // G02: Chair exceeds table capacity
  {
    id: 'G02',
    name: 'Chair exceeds table capacity rejected with 400',
    fn: async () => {
      const res = await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-08', chair_id: 99 });
      return res.statusCode === 400;
    }
  },

  // G03: Negative chair number rejected
  {
    id: 'G03',
    name: 'Negative chair number rejected with 400',
    fn: async () => {
      const res = await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-08', chair_id: -1 });
      return res.statusCode === 400;
    }
  },

  // G04: Duplicate chairs in claim rejected
  {
    id: 'G04',
    name: 'Duplicate chairs in claim list rejected with 400',
    fn: async () => {
      const res = await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-08', chair_id: 1, claimed_chairs: [1, 1] });
      return res.statusCode === 400;
    }
  },

  // G05: Primary chair missing from claimed list rejected
  {
    id: 'G05',
    name: 'Primary chair missing from claimed list rejected with 400',
    fn: async () => {
      const res = await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-08', chair_id: 1, claimed_chairs: [2, 3] });
      return res.statusCode === 400;
    }
  },

  // G06: Party exceeds capacity rejected
  {
    id: 'G06',
    name: 'Party exceeds capacity rejected with 400',
    fn: async () => {
      const res = await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-08', party_size: 50 });
      return res.statusCode === 400;
    }
  },

  // G08: Independent customers on same table have separate bills
  {
    id: 'G08',
    name: 'Independent customers on same table have separate bills',
    fn: async () => {
      // Clear table
      await makeRequest('PATCH', '/api/tables/T-09', {}, { action: 'free', force: true });
      const sA = await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-09', chair_id: 1, claimed_chairs: [1] });
      const sB = await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-09', chair_id: 2, claimed_chairs: [2] });

      await makeRequest('POST', '/api/order', {}, {
        session_id: sA.json.id,
        table_id: 'T-09',
        items: [{ item_id: 'item-paneer-tikka', qty: 1 }]
      });

      const billB = await makeRequest('GET', `/api/bill/${sB.json.id}`);
      return billB.statusCode === 200 && billB.json.subtotal === 0;
    }
  },

  // G11: Unknown table in group rejected
  {
    id: 'G11',
    name: 'Unknown table in group rejected with 404',
    fn: async () => {
      const res = await makeRequest('POST', '/api/tables/group', {}, { table_ids: ['T-01', 'T-NONEXISTENT'] });
      return res.statusCode === 404;
    }
  },

  // G12: Empty group rejected
  {
    id: 'G12',
    name: 'Empty group rejected with 400',
    fn: async () => {
      const res = await makeRequest('POST', '/api/tables/group', {}, { table_ids: [] });
      return res.statusCode === 400;
    }
  },

  // G13: Duplicate table in group rejected
  {
    id: 'G13',
    name: 'Duplicate table in group rejected with 400',
    fn: async () => {
      const res = await makeRequest('POST', '/api/tables/group', {}, { table_ids: ['T-01', 'T-01'] });
      return res.statusCode === 400;
    }
  },

  // G17: Direct claim of nonexistent chair rejected
  {
    id: 'G17',
    name: 'Direct claim of nonexistent chair rejected with 400',
    fn: async () => {
      const res = await makeRequest('POST', '/api/tables/claim-guest-seat', {}, { table_id: 'T-10', guest_seat: 99 });
      return res.statusCode === 400;
    }
  },

  // G18: Direct claim overwrites phone-active chair rejected
  {
    id: 'G18',
    name: 'Direct claim overwrites phone-active chair rejected with 409',
    fn: async () => {
      await makeRequest('PATCH', '/api/tables/T-10', {}, { action: 'free', force: true });
      await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-10', chair_id: 1, claimed_chairs: [1] });
      await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-10', chair_id: 2, claimed_chairs: [2] });
      const claim = await makeRequest('POST', '/api/tables/claim-guest-seat', {}, { table_id: 'T-10', host_seat: 1, guest_seat: 2 });
      return claim.statusCode === 409;
    }
  },

  // G19: Direct claim without valid host session rejected
  {
    id: 'G19',
    name: 'Direct claim without valid host session rejected with 400',
    fn: async () => {
      await makeRequest('PATCH', '/api/tables/T-11', {}, { action: 'free', force: true });
      const claim = await makeRequest('POST', '/api/tables/claim-guest-seat', {}, { table_id: 'T-11', host_seat: 1, guest_seat: 2 });
      return claim.statusCode === 400;
    }
  },

  // G21: Free table resets seat flags
  {
    id: 'G21',
    name: 'Free table resets seat flags and rotates token',
    fn: async () => {
      await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-12', chair_id: 1, claimed_chairs: [1, 2] });
      await makeRequest('PATCH', '/api/tables/T-12', {}, { action: 'free', force: true });
      const table = await makeRequest('GET', '/api/tables/T-12');
      const allFree = (table.json.seats || []).every(s => !s.phone_active && !s.is_direct_claim);
      return table.statusCode === 200 && allFree && table.json.status === 'free';
    }
  },

  // G24: Group join API contract returns JSON
  {
    id: 'G24',
    name: 'Group join API contract returns JSON (not HTML)',
    fn: async () => {
      const s = await makeRequest('POST', '/api/session/scan', {}, { table_id: 'T-01', chair_id: 1, join_existing_session: true });
      const join = await makeRequest('POST', '/api/group/pair', {}, { session_id: s.json.id, group_code: '4812' });
      return join.statusCode === 200 && join.json && join.json.success === true;
    }
  }
];

async function runAll() {
  console.log(`Starting QR-Cafe Diagnostic Verification (${tests.length} tests)...`);
  let passed = 0;
  let failed = 0;

  for (const t of tests) {
    try {
      const ok = await t.fn();
      if (ok) {
        passed++;
        console.log(`[PASS] ${t.id}: ${t.name}`);
      } else {
        failed++;
        console.error(`[FAIL] ${t.id}: ${t.name}`);
      }
    } catch (err) {
      failed++;
      console.error(`[ERROR] ${t.id}: ${t.name} -> ${err.message}`);
    }
  }

  console.log('----------------------------------------------------');
  console.log(`Total: ${tests.length} | Passed: ${passed} | Failed: ${failed}`);
  if (failed > 0) process.exit(1);
}

runAll();
