const jwt = require('jsonwebtoken');
const SESSION_SECONDS = 7 * 24 * 60 * 60;
function cookieNames(role) {
  const portal = role === 'CLIENT' ? 'client' : role === 'FREELANCER' ? 'freelancer' : null;
  if (!portal) throw new Error('Unsupported portal session');
  return {token:`justfai_${portal}_token`,user:`justfai_${portal}_user_info`};
}
function cookieOptions() {
  return {path:'/',httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:process.env.NODE_ENV==='production' ? 'none' : 'lax',maxAge:SESSION_SECONDS*1000};
}
function requestPortal(req) {
  const path=req.originalUrl || req.baseUrl || '';
  if (/^\/api\/clients?(?:\/|$)/.test(path)) return 'CLIENT';
  if (/^\/api\/freelancers(?:\/|$)/.test(path)) return 'FREELANCER';
  const hint=String(req.headers?.['x-justfai-portal'] || '').toUpperCase();
  return ['CLIENT','FREELANCER'].includes(hint) ? hint : null;
}
function selectSessionToken(req, role=requestPortal(req)) {
  const scoped=role && req.cookies?.[cookieNames(role).token];
  if (scoped) return scoped;
  const header=req.headers?.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7);
  // Legacy cookies are accepted only by callers without a portal selector.
  return role ? null : req.cookies?.token;
}
function clearSession(res, role) {
  const names=cookieNames(role);
  const {maxAge,...options}=cookieOptions();
  res.clearCookie(names.token,options);
  res.clearCookie(names.user,{...options,httpOnly:false});
}
function verifySessionToken(token, role) {
  const decoded=jwt.verify(token,process.env.JWT_SECRET || 'JUSTFAI');
  if (decoded.purpose || !decoded.id || !['CLIENT','FREELANCER','ADMIN'].includes(decoded.role) || (role && decoded.role!==role)) throw new Error('Invalid portal session');
  return decoded;
}
function assertCurrentSession(user, account) {
  if ((user.tokenVersion || 0) !== (account.tokenVersion || 0)) throw Object.assign(new Error('Your session was revoked. Please log in again.'), {status:401});
}
module.exports={assertCurrentSession,SESSION_SECONDS,cookieNames,cookieOptions,requestPortal,selectSessionToken,clearSession,verifySessionToken};
