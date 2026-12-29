// First-party authentication against the Express API. Sessions live in an
// HttpOnly cookie, so the browser asks the server whether one exists.

async function apiRequest(path, { method = "GET", body } = {}) {
  const response = await fetch(path, {
    method,
    credentials: "include",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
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

const post = (path, body) => apiRequest(path, { method: "POST", body });

export const authClient = {
  me: async () => {
    try {
      return (await apiRequest("/api/auth/me")).user;
    } catch (error) {
      if (error.status === 401) return null;
      throw error;
    }
  },
  login: ({ email, password }) => post("/api/auth/login", { email, password }),
  verifyMfa: (values) => post("/api/auth/mfa/verify", values),
  register: (values) => post("/api/auth/register", values),
  verifyOtp: ({ email, otpCode }) => post("/api/auth/verify-email", { email, otpCode }),
  resendOtp: (email) => post("/api/auth/resend-verification", { email }),
  resetPasswordRequest: (email) => post("/api/auth/forgot-password", { email }),
  resetPassword: ({ resetToken, newPassword }) => post("/api/auth/reset-password", { resetToken, newPassword }),
  updateMe: async (values) => (await apiRequest("/api/auth/me", { method: "PATCH", body: values })).user,
  logout: () => post("/api/auth/logout"),
  redirectToLogin: (returnTo = "/") => {
    const query = returnTo && returnTo !== "/" ? `?returnTo=${encodeURIComponent(returnTo)}` : "";
    window.location.assign(`/login${query}`);
  },
  loginWithGoogle: (returnTo = "/") => {
    window.location.assign(`/api/auth/google?returnTo=${encodeURIComponent(returnTo)}`);
  },
};
