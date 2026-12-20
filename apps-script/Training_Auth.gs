/**
 * Training module — who is calling.
 * 1) Verifies Telegram Mini App initData (HMAC-SHA256 with the bot token), as described in
 *    https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 * 2) Finds the person in the Operators sheet by the Telegram column.
 * The client never sends its own ID or role; both come only from the verified initData.
 */

function training_verifyInitData_(initData) {
  const raw = String(initData || '');
  if (!raw) throw new Error('Open this page from the Telegram bot.');

  const token = training_prop_('TELEGRAM_BOT_TOKEN');
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not set in Script Properties.');

  const pairs = {};
  raw.split('&').forEach(function (part) {
    if (!part) return;
    const eq = part.indexOf('=');
    const key = decodeURIComponent((eq > -1 ? part.slice(0, eq) : part).replace(/\+/g, ' '));
    const val = decodeURIComponent((eq > -1 ? part.slice(eq + 1) : '').replace(/\+/g, ' '));
    pairs[key] = val;
  });

  const receivedHash = String(pairs.hash || '').toLowerCase();
  if (!receivedHash) throw new Error('Telegram signature is missing.');

  const dataCheckString = Object.keys(pairs)
    .filter(function (k) { return k !== 'hash'; })
    .sort()
    .map(function (k) { return k + '=' + pairs[k]; })
    .join('\n');

  const secretKey = Utilities.computeHmacSha256Signature(
    Utilities.newBlob(token).getBytes(),
    Utilities.newBlob('WebAppData').getBytes()
  );
  const sig = Utilities.computeHmacSha256Signature(
    Utilities.newBlob(dataCheckString).getBytes(),
    secretKey
  );
  const calcHash = sig.map(function (b) {
    const v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');

  if (calcHash !== receivedHash) throw new Error('Telegram signature is invalid.');

  const maxAgeHours = Number(training_prop_('TRAINING_INITDATA_MAX_AGE_HOURS')) || 168;
  const authDate = Number(pairs.auth_date || 0);
  if (!authDate || (Date.now() / 1000 - authDate) > maxAgeHours * 3600) {
    throw new Error('Session expired. Close and reopen the page from the bot.');
  }

  let user = null;
  try { user = JSON.parse(pairs.user || 'null'); } catch (e) { user = null; }
  if (!user || !user.id) throw new Error('Telegram user is missing.');

  return {
    tgId: String(user.id),
    username: String(user.username || '').replace(/^@/, '').toLowerCase(),
    firstName: String(user.first_name || ''),
    lastName: String(user.last_name || '')
  };
}

/**
 * Returns {tgId, name, role, source, operatorId} or throws if the person has no access.
 * GUESS (to confirm with the owner):
 *   - Operators.roleType "manager" → manager, "admin" → admin, anything else → operator.
 *   - Operators.Status containing "inactive", "terminated", "fired", "уволен", "archiv" → no access.
 */
function training_resolveUser_(tg) {
  const byOperators = training_findInOperators_(tg);
  if (byOperators) return byOperators;

  throw new Error('Your Telegram is not in the operators list. Ask your manager to add it.');
}

/**
 * People from the Operators sheet (read by headers, read-only).
 * The Telegram column may hold a numeric ID or a @username, like the existing findOperatorByTelegram().
 */
function training_readOperators_() {
  const sheet = training_getSS_().getSheetByName('Operators');
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0].map(function (h) { return String(h).trim(); });

  const idxId = training_col_(headers, 'ID');
  const idxName = training_col_(headers, 'ФИО');
  const idxTg = training_col_(headers, 'Telegram');
  const idxRole = training_col_(headers, 'roleType');
  const idxStatus = training_col_(headers, 'Status');
  if (idxTg === -1) return [];

  const list = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const tgVal = String(row[idxTg] || '').replace(/^@/, '').trim().toLowerCase();
    const idVal = idxId > -1 ? String(row[idxId] || '').trim() : '';
    // People without Telegram are kept so the manager can assign courses in advance;
    // they cannot sign in until Telegram is filled (training_personMatches_ needs tgId or username).
    if (!tgVal && !idVal) continue;
    const status = idxStatus > -1 ? String(row[idxStatus] || '').toLowerCase() : '';
    const roleRaw = idxRole > -1 ? String(row[idxRole] || '').trim().toLowerCase() : '';
    list.push({
      tgId: /^\d+$/.test(tgVal) ? tgVal : '',
      username: /^\d+$/.test(tgVal) ? '' : tgVal,
      name: idxName > -1 ? String(row[idxName] || '').trim() : '',
      role: roleRaw === 'manager' ? 'manager' : (roleRaw === 'admin' ? 'admin' : 'operator'),
      active: !/inactive|terminated|fired|уволен|archiv/.test(status),
      operatorId: idVal,
      hasTelegram: !!tgVal,
      source: 'operators'
    });
  }
  return list;
}

function training_personMatches_(person, tg) {
  return (person.tgId && person.tgId === tg.tgId) || (person.username && tg.username && person.username === tg.username);
}

function training_toUser_(person, tg) {
  if (!person.active) throw new Error('Your training access is turned off.');
  return {
    tgId: tg.tgId,
    username: tg.username,
    name: person.name || (tg.firstName + ' ' + tg.lastName).trim(),
    role: person.role,
    source: person.source,
    operatorId: person.operatorId
  };
}

function training_findInOperators_(tg) {
  const p = training_readOperators_().filter(function (x) { return training_personMatches_(x, tg); })[0];
  return p ? training_toUser_(p, tg) : null;
}
