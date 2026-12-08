// Preserve existing route imports while reusing the existing first-party
// session implementation. Legacy Bearer auth is restricted to
// requireBase44User on the dedicated account-exchange endpoint.
export { requireSessionUser as requireAppUser } from "../auth/session.js";
