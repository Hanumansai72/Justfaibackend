const { OAuth2Client } = require('google-auth-library');
const axios = require('axios');
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const client = new OAuth2Client(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, 'postmessage');
function normalize(payload) {
  if (!payload?.sub || !payload.email || ![true,'true'].includes(payload.email_verified)) throw new Error('A verified Google email is required.');
  return {email:payload.email.trim().toLowerCase(),fullName:payload.name || payload.given_name || payload.email.split('@')[0],picture:payload.picture || null,googleId:payload.sub};
}
async function verifyGoogleTokenOrCode({credential,token,access_token,code}) {
  if (!GOOGLE_CLIENT_ID) throw Object.assign(new Error('Google authentication is not configured.'),{status:503});
  try {
    if (code) { const {tokens}=await client.getToken(code); credential=tokens.id_token; access_token=tokens.access_token; }
    if (credential) { const ticket=await client.verifyIdToken({idToken:credential,audience:GOOGLE_CLIENT_ID}); return normalize(ticket.getPayload()); }
    const accessToken=access_token || token;
    if (!accessToken) throw new Error('Google token required');
    const info=await client.getTokenInfo(accessToken);
    if (info.aud!==GOOGLE_CLIENT_ID || info.expiry_date<=Date.now()) throw new Error('Invalid Google token audience or expiry');
    const {data}=await axios.get('https://www.googleapis.com/oauth2/v3/userinfo',{headers:{Authorization:`Bearer ${accessToken}`},timeout:10000});
    return normalize(data);
  } catch { throw Object.assign(new Error('Google sign-in could not be verified. Please try again.'),{status:401}); }
}
module.exports={verifyGoogleTokenOrCode,GOOGLE_CLIENT_ID,GOOGLE_CLIENT_SECRET};
