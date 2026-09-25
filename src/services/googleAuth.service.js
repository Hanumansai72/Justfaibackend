const { OAuth2Client } = require("google-auth-library");
const axios = require("axios");

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "";

const client = new OAuth2Client(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, "postmessage");

/**
 * Verify Google Token or Code and return normalized user profile
 * @param {Object} param0 { credential, token, access_token, code }
 * @returns {Promise<{ email: string, fullName: string, picture: string, googleId: string }>}
 */
async function verifyGoogleTokenOrCode({ credential, token, access_token, code }) {
  // 1. If authorization code is provided, exchange for tokens
  if (code) {
    try {
      const { tokens } = await client.getToken(code);
      if (tokens.id_token) {
        const ticket = await client.verifyIdToken({
          idToken: tokens.id_token,
          audience: GOOGLE_CLIENT_ID,
        });
        const payload = ticket.getPayload();
        return {
          email: payload.email,
          fullName: payload.name || payload.given_name || payload.email.split("@")[0],
          picture: payload.picture,
          googleId: payload.sub,
        };
      } else if (tokens.access_token) {
        const userInfoRes = await axios.get("https://www.googleapis.com/oauth2/v3/userinfo", {
          headers: { Authorization: `Bearer ${tokens.access_token}` },
        });
        return {
          email: userInfoRes.data.email,
          fullName: userInfoRes.data.name || userInfoRes.data.email.split("@")[0],
          picture: userInfoRes.data.picture,
          googleId: userInfoRes.data.sub,
        };
      }
    } catch (codeErr) {
      console.error("Error exchanging Google authorization code:", codeErr.message);
      throw new Error("Failed to exchange Google authorization code");
    }
  }

  // 2. If ID Token (credential) is provided
  if (credential) {
    try {
      const ticket = await client.verifyIdToken({
        idToken: credential,
        audience: GOOGLE_CLIENT_ID,
      });
      const payload = ticket.getPayload();
      return {
        email: payload.email,
        fullName: payload.name || payload.given_name || payload.email.split("@")[0],
        picture: payload.picture,
        googleId: payload.sub,
      };
    } catch (idErr) {
      try {
        const res = await axios.get(
          `https://oauth2.googleapis.com/tokeninfo?id_token=${credential}`
        );
        return {
          email: res.data.email,
          fullName: res.data.name || res.data.email.split("@")[0],
          picture: res.data.picture,
          googleId: res.data.sub,
        };
      } catch (fallbackErr) {
        console.error("Error verifying Google ID token:", fallbackErr.message);
        throw new Error("Invalid Google credential token");
      }
    }
  }

  // 3. If access_token is provided
  const accessToken = access_token || token;
  if (accessToken) {
    try {
      const res = await axios.get("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      return {
        email: res.data.email,
        fullName: res.data.name || res.data.email.split("@")[0],
        picture: res.data.picture,
        googleId: res.data.sub,
      };
    } catch (accessErr) {
      console.error("Error fetching Google userinfo:", accessErr.message);
      throw new Error("Invalid Google access token");
    }
  }

  throw new Error("No valid Google credential, token, or code provided");
}

module.exports = {
  verifyGoogleTokenOrCode,
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
};
