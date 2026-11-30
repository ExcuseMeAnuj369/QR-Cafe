const crypto = require('crypto');

// Map of token -> session/user info
const activeStaffSessions = new Map();

function createStaffToken(staff) {
  const token = 'stf_' + crypto.randomBytes(24).toString('hex');
  const sessionInfo = {
    staff_id: String(staff.id),
    name: staff.name,
    role: (staff.role || '').toLowerCase(),
    staffRole: (staff.staffRole || staff.role || '').toLowerCase(),
    created_at: Date.now()
  };
  activeStaffSessions.set(token, sessionInfo);
  return token;
}

function verifyStaffToken(token) {
  if (!token) return null;
  const clean = token.replace(/^Bearer\s+/i, '').trim();
  return activeStaffSessions.get(clean) || null;
}

// Sanitize staff record for public or staff viewing (strip Aadhaar, PAN, Bank account, PIN)
function sanitizeStaff(staff, isOwner = false) {
  if (!staff) return null;
  if (isOwner) return { ...staff };
  const safe = { ...staff };
  delete safe.pin;
  delete safe.aadhaar;
  delete safe.pan;
  delete safe.accountNumber;
  delete safe.ifsc;
  return safe;
}

module.exports = {
  createStaffToken,
  verifyStaffToken,
  sanitizeStaff
};
