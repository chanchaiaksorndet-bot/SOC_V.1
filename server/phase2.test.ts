import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  parseCookies,
  signAccessToken,
  signFileDownloadToken,
  verifyAccessToken,
  verifyFileDownloadToken,
  verifyPassword,
} from './lib/auth.ts';
import { assertFileAccess, type ActorContext } from './middleware/actor.ts';

const TEST_SECRET = 'test-jwt-secret-key-for-unit-tests-only-123456';

test('scrypt password hashing verifies valid passwords and rejects wrong passwords', () => {
  const hash1 = hashPassword('OffshoreSSHE#2026');
  const hash2 = hashPassword('OffshoreSSHE#2026');

  assert.ok(hash1.startsWith('scrypt$'));
  assert.notEqual(hash1, hash2); // unique per-password random salt
  assert.equal(verifyPassword('OffshoreSSHE#2026', hash1), true);
  assert.equal(verifyPassword('WrongPassword', hash1), false);
  assert.equal(verifyPassword('OffshoreSSHE#2026', 'malformed-hash'), false);
});

test('HS256 JWT signing verifies intact claims and rejects tampered or expired tokens', () => {
  const token = signAccessToken(
    {
      sub: 'usr-sshe-01',
      email: 'napawan@rig-alpha.offshore.local',
      name: 'นภาวรรณ ศรีสุข',
      role: 'sshe_reviewer',
      siteId: 'RIG-ALPHA',
      shift: 'Day',
    },
    3600,
    TEST_SECRET
  );

  const verified = verifyAccessToken(token, TEST_SECRET);
  assert.ok(verified);
  assert.equal(verified.sub, 'usr-sshe-01');
  assert.equal(verified.role, 'sshe_reviewer');
  assert.equal(verified.siteId, 'RIG-ALPHA');

  // Tampering payload invalidates signature
  const [h, , s] = token.split('.');
  const forgedPayload = Buffer.from(JSON.stringify({ sub: 'usr-admin-01', role: 'sshe_admin', exp: 9999999999 })).toString('base64url');
  assert.equal(verifyAccessToken(`${h}.${forgedPayload}.${s}`, TEST_SECRET), null);

  // Wrong secret rejected
  assert.equal(verifyAccessToken(token, 'different-secret-key-000000000'), null);

  // Expired token rejected
  const expired = signAccessToken(
    {
      sub: 'usr-sshe-01',
      email: 'napawan@rig-alpha.offshore.local',
      name: 'นภาวรรณ',
      role: 'sshe_reviewer',
      siteId: 'RIG-ALPHA',
      shift: 'Day',
    },
    -5,
    TEST_SECRET
  );
  assert.equal(verifyAccessToken(expired, TEST_SECRET), null);
});

test('Short-lived HMAC file download token validates fileId, actorId, and expiry', () => {
  const { exp, sig } = signFileDownloadToken('FILE-2612-ABCD', 'usr-sshe-01', 60, TEST_SECRET);
  assert.equal(verifyFileDownloadToken('FILE-2612-ABCD', 'usr-sshe-01', exp, sig, TEST_SECRET), true);
  assert.equal(verifyFileDownloadToken('FILE-2612-OTHER', 'usr-sshe-01', exp, sig, TEST_SECRET), false);
  assert.equal(verifyFileDownloadToken('FILE-2612-ABCD', 'usr-crew-01', exp, sig, TEST_SECRET), false);
  assert.equal(verifyFileDownloadToken('FILE-2612-ABCD', 'usr-sshe-01', exp - 120, sig, TEST_SECRET), false);
});

test('Cookie parser extracts HttpOnly session token safely', () => {
  const parsed = parseCookies('foo=bar; smart_soc_session=abc.def.ghi; theme=dark');
  assert.equal(parsed.smart_soc_session, 'abc.def.ghi');
  assert.equal(parsed.theme, 'dark');
});

test('Private File RBAC enforces Blueprint Page 3 privacy & site scope', () => {
  const alphaFile = { siteId: 'RIG-ALPHA', uploaderId: 'usr-crew-01' };
  const bravoFile = { siteId: 'RIG-BRAVO', uploaderId: 'usr-crew-bravo' };

  const crewOwn: ActorContext = { id: 'usr-crew-01', name: 'Crew 1', role: 'crew', siteId: 'RIG-ALPHA', authenticated: true };
  const crewOther: ActorContext = { id: 'usr-crew-02', name: 'Crew 2', role: 'crew', siteId: 'RIG-ALPHA', authenticated: true };
  const ssheAlpha: ActorContext = { id: 'usr-sshe-01', name: 'SSHE', role: 'sshe_reviewer', siteId: 'RIG-ALPHA', authenticated: true };
  const exec: ActorContext = { id: 'usr-exec-01', name: 'OIM', role: 'executive', siteId: 'ALL', authenticated: true };
  const itAdmin: ActorContext = { id: 'usr-it-01', name: 'IT', role: 'it_settings', siteId: 'RIG-ALPHA', authenticated: true };

  assert.equal(assertFileAccess(crewOwn, alphaFile).allowed, true);
  assert.equal(assertFileAccess(crewOther, alphaFile).allowed, false);
  assert.equal(assertFileAccess(ssheAlpha, alphaFile).allowed, true);
  assert.equal(assertFileAccess(ssheAlpha, bravoFile).allowed, false);
  // Blueprint Page 3: Executive & IT Settings cannot open raw SOC card photos
  assert.equal(assertFileAccess(exec, alphaFile).allowed, false);
  assert.equal(assertFileAccess(itAdmin, alphaFile).allowed, false);
});
