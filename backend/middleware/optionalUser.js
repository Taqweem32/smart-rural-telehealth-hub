import authUser from "./authUser.js";

// For routes open to guests: a request that carries a patient token is
// checked exactly like authUser (an invalid or expired token is refused, so
// the app signs out); a request without one continues as a guest.
const optionalUser = (req, res, next) => {
  if (!req.headers.token) return next();
  return authUser(req, res, next);
};

export default optionalUser;
