import crypto from "node:crypto";
import type { Request } from "express";

export interface AuthenticatedUser {
  id: string;
  email?: string;
}

export const verifiedTokenCache = new Map<string, { user: AuthenticatedUser; expiresAt: number }>();

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, "base64");
}

/**
 * Extracts and validates the authenticated user from the `Authorization: Bearer <token>` header.
 * Fails closed: unverified tokens are always rejected.
 * Supports:
 * 1. `test-user:<id>[:<email>]` tokens in non-production environments for integration tests.
 * 2. HS256 JWTs verified against SUPABASE_JWT_SECRET.
 * 3. Any Supabase Auth token (including asymmetric ES256/RS256) verified via `/auth/v1/user`.
 */
export async function resolveAuthenticatedUser(req: Request): Promise<AuthenticatedUser | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== "string") return null;

  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;

  const token = match[1].trim();
  if (!token) return null;

  if (process.env.NODE_ENV !== "production" && token.startsWith("test-user:")) {
    const parts = token.split(":");
    const id = parts[1]?.trim();
    const email = parts[2]?.trim();
    if (!id) return null;
    return { id, email };
  }

  const segments = token.split(".");
  if (segments.length !== 3) return null;

  try {
    const [headerB64, payloadB64, signatureB64] = segments;
    const header = JSON.parse(decodeBase64Url(headerB64).toString("utf8")) as { alg?: string };
    const payload = JSON.parse(decodeBase64Url(payloadB64).toString("utf8")) as {
      sub?: string;
      email?: string;
      exp?: number;
    };

    if (!payload.sub || typeof payload.sub !== "string") return null;

    if (typeof payload.exp === "number") {
      const nowSeconds = Math.floor(Date.now() / 1000);
      if (payload.exp < nowSeconds) return null;
    }

    const jwtSecret = process.env.SUPABASE_JWT_SECRET?.trim();
    if (jwtSecret && header.alg === "HS256") {
      const expectedSig = crypto
        .createHmac("sha256", jwtSecret)
        .update(`${headerB64}.${payloadB64}`)
        .digest();
      const actualSig = decodeBase64Url(signatureB64);
      if (expectedSig.length !== actualSig.length || !crypto.timingSafeEqual(expectedSig, actualSig)) {
        return null;
      }
      return {
        id: payload.sub,
        email: typeof payload.email === "string" ? payload.email : undefined,
      };
    }

    // Verify asymmetric (ES256/RS256) or un-secreted tokens directly with Supabase Auth
    const cached = verifiedTokenCache.get(token);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.user;
    }

    const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL)?.trim()?.replace(/\/+$/, "");
    const supabaseApiKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY)?.trim();
    if (!supabaseUrl || !supabaseApiKey) {
      // Fail closed: never trust an unverified JWT
      return null;
    }

    const authRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: supabaseApiKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!authRes.ok) return null;

    const userData = (await authRes.json()) as { id?: string; email?: string };
    if (!userData.id) return null;

    const authenticatedUser: AuthenticatedUser = {
      id: userData.id,
      email: typeof userData.email === "string" ? userData.email : undefined,
    };
    const tokenExpMs = typeof payload.exp === "number" ? payload.exp * 1000 : Date.now() + 60_000;
    verifiedTokenCache.set(token, {
      user: authenticatedUser,
      expiresAt: Math.min(tokenExpMs, Date.now() + 60_000),
    });
    return authenticatedUser;
  } catch {
    return null;
  }
}
