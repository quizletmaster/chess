import { createHash, randomBytes } from 'node:crypto';

/**
 * Minimal Google OAuth 2.0 / OpenID Connect client (authorization code flow with PKCE).
 * Docs: https://developers.google.com/identity/openid-connect/openid-connect
 */
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export type GoogleClaims = {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  given_name?: string;
};

export function randomToken() {
  return randomBytes(32).toString('base64url');
}

export class GoogleOAuth {
  constructor(
    private clientId: string,
    private clientSecret: string,
    private redirectUri: string,
  ) {}

  authorizationUrl(state: string, codeVerifier: string) {
    const challenge = createHash('sha256').update(codeVerifier).digest('base64url');
    const url = new URL(AUTH_URL);
    url.search = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    return url;
  }

  /** Exchanges the code for tokens and returns the user's identity claims. */
  async exchangeCode(code: string, codeVerifier: string): Promise<GoogleClaims> {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        code_verifier: codeVerifier,
        client_id: this.clientId,
        client_secret: this.clientSecret,
        redirect_uri: this.redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    if (!res.ok) throw new Error(`Google token exchange failed: ${res.status} ${await res.text()}`);
    const body = (await res.json()) as { id_token?: string };
    if (!body.id_token) throw new Error('Google did not return an ID token');

    // The ID token came straight from Google's token endpoint over HTTPS, so per
    // Google's docs we can read its claims without verifying the signature.
    const payload = body.id_token.split('.')[1];
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as GoogleClaims & { aud?: string };
    if (claims.aud !== this.clientId || !claims.sub) throw new Error('Google ID token is not for this app');
    return claims;
  }
}
