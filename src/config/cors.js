const allowed = new Set((process.env.CORS_ORIGINS || '').split(',').map(s=>s.trim()).filter(Boolean));
function allowedOrigin(origin) {
  if(!origin)return true;
  try { const url=new URL(origin); return allowed.has(url.origin) || (process.env.NODE_ENV!=='production' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname) && ['http:','https:'].includes(url.protocol)); } catch { return false; }
}
module.exports={allowedOrigin,options:{origin:(origin,cb)=>cb(null,allowedOrigin(origin)),credentials:true}};
