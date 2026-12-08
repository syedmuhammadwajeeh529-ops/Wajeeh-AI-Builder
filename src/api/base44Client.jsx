import { getAccessToken } from "@base44/sdk";
import { dataClient } from "@/api/dataClient";
import { legacyBase44 } from "@/api/legacyBase44Client";
import { migrateLegacyData } from "@/lib/legacyDataMigration";

const SESSION_HINT_KEY = "wajeeh_first_party_session";
const isBrowser = typeof window !== "undefined";
const usesMysql = import.meta.env.VITE_DATA_BACKEND === "mysql";

function setLocalSessionHint(active) {
  if (!isBrowser) return;
  if (active) window.localStorage.setItem(SESSION_HINT_KEY, "1");
  else window.localStorage.removeItem(SESSION_HINT_KEY);
}

async function apiRequest(path, { method = "GET", body, token } = {}) {
  const response = await fetch(path, {
    method,
    credentials: "include",
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || payload.detail || "The authentication request failed");
    error.status = response.status;
    error.code = payload.code;
    throw error;
  }
  return payload;
}

async function exchangeLegacyAccount(legacyUser) {
  if (!usesMysql) return legacyUser;
  await migrateLegacyData(legacyUser.id);
  const token = getAccessToken();
  if (!token) throw new Error("The legacy sign-in session could not be verified. Please sign in again.");
  const result = await apiRequest("/api/auth/legacy-exchange", { method: "POST", token });
  setLocalSessionHint(true);
  return result.user;
}

async function currentUser() {
  try {
    const result = await apiRequest("/api/auth/me");
    setLocalSessionHint(true);
    return result.user;
  } catch (error) {
    if (error.status === 401) {
      setLocalSessionHint(false);
      if (legacyBase44.auth.hasToken()) {
        const legacyUser = await legacyBase44.auth.me();
        return exchangeLegacyAccount(legacyUser);
      }
      return null;
    }

    if (!usesMysql && legacyBase44.auth.hasToken()) return legacyBase44.auth.me();
    if (!usesMysql && (!error.status || error.status >= 500)) return null;
    throw error;
  }
}

const auth = {
  // The browser always checks the server cookie because HttpOnly cookies are
  // deliberately inaccessible to JavaScript. The API decides whether a session exists.
  hasToken: () => isBrowser || legacyBase44.auth.hasToken(),
  me: currentUser,
  login: async ({ email, password }) => {
    const result = await apiRequest("/api/auth/login", { method: "POST", body: { email, password } });
    setLocalSessionHint(true);
    return result;
  },
  register: (values) => usesMysql
    ? apiRequest("/api/auth/register", { method: "POST", body: values })
    : legacyBase44.auth.register(values),
  verifyOtp: async ({ email, otpCode }) => {
    if (!usesMysql) return legacyBase44.auth.verifyOtp({ email, otpCode });
    const result = await apiRequest("/api/auth/verify-email", { method: "POST", body: { email, otpCode } });
    setLocalSessionHint(true);
    return result;
  },
  resendOtp: (email) => usesMysql
    ? apiRequest("/api/auth/resend-verification", { method: "POST", body: { email } })
    : legacyBase44.auth.resendOtp(email),
  resetPasswordRequest: (email) => usesMysql
    ? apiRequest("/api/auth/forgot-password", { method: "POST", body: { email } })
    : legacyBase44.auth.resetPasswordRequest(email),
  resetPassword: ({ resetToken, newPassword }) => usesMysql
    ? apiRequest("/api/auth/reset-password", { method: "POST", body: { resetToken, newPassword } })
    : legacyBase44.auth.resetPassword({ resetToken, newPassword }),
  updateMe: async (values) => {
    if (!usesMysql && !window.localStorage.getItem(SESSION_HINT_KEY)) {
      return legacyBase44.auth.updateMe(values);
    }
    const result = await apiRequest("/api/auth/me", { method: "PATCH", body: values });
    return result.user;
  },
  logout: async () => {
    if (isBrowser) await apiRequest("/api/auth/logout", { method: "POST" }).catch(() => {});
    setLocalSessionHint(false);
    if (legacyBase44.auth.hasToken()) legacyBase44.auth.logout(window.location.origin);
  },
  redirectToLogin: (returnTo = "/") => {
    if (!isBrowser) return;
    const query = returnTo && returnTo !== "/" ? `?returnTo=${encodeURIComponent(returnTo)}` : "";
    window.location.assign(`/login${query}`);
  },
  loginWithProvider: (provider, returnTo = "/") => {
    if (!usesMysql) return legacyBase44.auth.loginWithProvider(provider, returnTo);
    if (provider !== "google") throw new Error("This sign-in provider is not configured");
    if (!isBrowser) return;
    window.location.assign(`/api/auth/google?returnTo=${encodeURIComponent(returnTo)}`);
  },
  // Legacy MFA handoff still needs to install the temporary Base44 token before
  // the account's records can be imported and exchanged for a first-party session.
  setToken: (token) => legacyBase44.auth.setToken(token),
};

export const base44 = { auth, entities: usesMysql ? dataClient.entities : legacyBase44.entities };
