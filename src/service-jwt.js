// Service tokens: how one Flisk service calls another for a person. A standard JWT, signed and checked by jose (ADR 0127, 0129).
//
//   header  {alg: "EdDSA", typ: "flisk-service+jwt", kid}
//   claims  {iss: calling service, act: {sub: calling service}, sub: the person's GitHub login, aud: origin of the called service,
//            scope: the one action, why: "person" | "approved" | "cleanup", iat, exp, jti,
//            sub_id (optional): {format: "iss_sub", iss: "https://github.com", sub: the person's numeric GitHub id}}
//
// sub_id is the registered claim for a second identifier of the subject (RFC 9493). A login can pass to someone else, the id
// cannot (ADR 0136). A caller sends it when it knows it; a service that keeps the id compares it, not the name.
//
// The caller signs with its own private key. The called service holds public keys only. flisk-sh/secrets sets both as Worker
// secrets and puts the key id, the time the key was made, in their names:
//
//   the caller    FS1_KEY_<kid>             PKCS#8 private key, b64url
//   the service   FS1_PUB_<CALLER>_<kid>    raw public key, b64url
//
// What a caller may do is a reviewed file in the service, its caller list:
//
//   { ship: { actions: ["pod_run"], why: ["person"], logins: ["optional"] } }
//
// Other repos take an exact copy of this file, so it imports nothing but jose. Never log a token and never put one in a URL.
import { base64url, decodeJwt, decodeProtectedHeader, errors, importJWK, jwtVerify, SignJWT } from 'jose';

export const TOKEN_TYPE = 'flisk-service+jwt';
export const TTL_SECONDS = 60;
export const REASONS = ['person', 'approved', 'cleanup'];
const ALG = 'EdDSA';
const CLOCK_SKEW_SECONDS = 5; // the caller's clock may be this far ahead
const MAX_CHARS = 2048;
const NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const LOGIN = /^(?!anon-)[a-z0-9-]{1,39}$/i; // a signed-out guest never reaches a private service
const JTI = /^[A-Za-z0-9_-]{16,64}$/;
const GITHUB = 'https://github.com';
const DIGITS = /^[1-9][0-9]{0,15}$/;
const isGithubId = (id) => Number.isSafeInteger(id) && id > 0;

export class ServiceJwtError extends Error {
  constructor(reason) {
    super(`service token refused: ${reason}`);
    this.name = 'ServiceJwtError';
    this.reason = reason;
  }
}
const need = (ok, reason) => {
  if (!ok) throw new ServiceJwtError(reason);
};
const matches = (pattern, value) => typeof value === 'string' && pattern.test(value);
const own = (object, key) => (typeof key === 'string' && object && Object.hasOwn(object, key) ? object[key] : undefined);

// The GitHub id in a sub_id claim, or undefined when the token has none. Anything else is refused.
function githubIdOf(subId) {
  if (subId === undefined) return undefined;
  need(subId?.format === 'iss_sub' && subId.iss === GITHUB && matches(DIGITS, subId.sub) && isGithubId(Number(subId.sub)), 'sub_id');
  return Number(subId.sub);
}

// Signs one call. privateKey is the caller's PKCS#8 key as base64url; now is unix seconds. githubId is the person's numeric
// GitHub id: leave it out (or null) when it is not known.
export async function signServiceJwt({ iss, kid, aud, login, githubId, action, why }, privateKey, now) {
  // A caller finds its own mistake here, not as a refusal from the other service.
  need(matches(NAME, iss), 'iss');
  need(matches(NAME, kid), 'kid');
  need(typeof aud === 'string' && aud, 'aud');
  need(matches(LOGIN, login), 'sub');
  need(matches(NAME, action), 'scope');
  need(REASONS.includes(why), 'why');
  need(githubId == null || isGithubId(githubId), 'sub_id');
  const subId = githubId == null ? {} : { sub_id: { format: 'iss_sub', iss: GITHUB, sub: String(githubId) } };
  const iat = Math.floor(now);
  return new SignJWT({ act: { sub: iss }, scope: action, why, ...subId })
    .setProtectedHeader({ alg: ALG, typ: TOKEN_TYPE, kid })
    .setIssuer(iss)
    .setSubject(login)
    .setAudience(aud)
    .setIssuedAt(iat)
    .setExpirationTime(iat + TTL_SECONDS)
    .setJti(crypto.randomUUID())
    .sign(await crypto.subtle.importKey('pkcs8', base64url.decode(privateKey), { name: 'Ed25519' }, false, ['sign']));
}

// The newest private key this Worker has, as {kid, privateKey}, or null when it has none yet.
export function newestKey(env) {
  const kid = Object.keys(env)
    .map((name) => (env[name] ? /^FS1_KEY_(\d{12})$/.exec(name)?.[1] : null))
    .reduce((newest, k) => (k && k > newest ? k : newest), '');
  return kid ? { kid, privateKey: env[`FS1_KEY_${kid}`] } : null;
}

// The caller list with the public keys this Worker has for each caller. A caller without a key is refused.
export function callersWithKeys(callers, env) {
  const out = {};
  for (const [iss, rules] of Object.entries(callers)) {
    const name = new RegExp(`^FS1_PUB_${iss.toUpperCase().replace(/-/g, '_')}_(\\d{12})$`);
    out[iss] = { ...rules, keys: {} };
    for (const [key, value] of Object.entries(env)) {
      const kid = name.exec(key)?.[1];
      if (kid) out[iss].keys[kid] = value;
    }
  }
  return out;
}

// jose says what is wrong in a code; the service logs one short word.
function reasonOf(err) {
  if (err instanceof errors.JWTExpired) return 'expired';
  if (err instanceof errors.JWTClaimValidationFailed) return err.claim;
  return err instanceof errors.JWTInvalid || err instanceof errors.JWSInvalid || err instanceof errors.JOSEAlgNotAllowed ? 'format' : 'signature';
}

// Checks a token. callers is this service's caller list with keys (callersWithKeys), aud its own origin, action the one this
// route runs (never one taken from the request), now unix seconds. Returns {iss, login, action, why, jti, exp}, plus githubId
// (a number) when the token names one, or throws ServiceJwtError(reason). The same token passes again until exp: a service whose action is not safe to repeat must refuse a
// jti it has seen.
export async function verifyServiceJwt(token, { callers, aud, action, now }) {
  need(typeof token === 'string' && token.length <= MAX_CHARS, 'format');
  need(typeof aud === 'string' && aud, 'aud');
  let header, unchecked;
  try {
    header = decodeProtectedHeader(token);
    unchecked = decodeJwt(token);
  } catch {
    need(false, 'format');
  }
  // Only used to pick the key. Everything below comes from the checked token.
  const caller = own(callers, unchecked.iss);
  need(caller, 'unknown_caller');
  const publicKey = own(caller.keys, header.kid);
  need(publicKey, 'unknown_key');

  let claims;
  try {
    const key = await importJWK({ kty: 'OKP', crv: 'Ed25519', x: publicKey }, ALG);
    const options = { algorithms: [ALG], typ: TOKEN_TYPE, audience: aud, currentDate: new Date(now * 1000), clockTolerance: CLOCK_SKEW_SECONDS, maxTokenAge: TTL_SECONDS, requiredClaims: ['exp', 'jti', 'sub'] };
    claims = (await jwtVerify(token, key, options)).payload;
  } catch (err) {
    need(false, reasonOf(err));
  }

  const { iss, sub: login, act, scope, why, iat, exp, jti } = claims;
  // The tolerance is for a clock that is ahead, not for a token that is over: a service forgets a used jti at exp.
  need(exp > now, 'expired');
  need(exp > iat && exp - iat <= TTL_SECONDS, 'exp');
  need(claims.aud === aud, 'aud');
  need(act?.sub === iss, 'act');
  need(matches(LOGIN, login), 'sub');
  need(matches(JTI, jti), 'jti');
  need(action && scope === action && caller.actions?.includes(action), 'scope');
  need(REASONS.includes(why) && caller.why?.includes(why), 'why');
  // GitHub logins ignore case.
  need(!caller.logins || caller.logins.some((l) => l.toLowerCase() === login.toLowerCase()), 'login_not_allowed');
  const githubId = githubIdOf(claims.sub_id);
  return { iss, login, action, why, jti, exp, ...(githubId === undefined ? {} : { githubId }) };
}

// The service token in "Authorization: Bearer <token>", or null when there is none: another kind of key also comes as Bearer,
// so this looks at the token's own type. A browser page never sends one.
export function serviceJwtOf(request) {
  const token = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') || '')?.[1];
  let type;
  try {
    type = decodeProtectedHeader(token).typ;
  } catch {
    return null;
  }
  if (type !== TOKEN_TYPE) return null;
  need(!request.headers.has('origin'), 'origin');
  return token;
}
