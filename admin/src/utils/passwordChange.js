// Phase 8A. Accounts whose password was set by an administrator must choose
// their own before using the portal. The server enforces this (403
// PASSWORD_CHANGE_REQUIRED); the portal remembers it for this tab so the
// change-password page can explain why it is shown.
const storageKey = "passwordChangeRequired";
export const changePasswordPath = "/change-password";

export const markPasswordChangeRequired = () => {
  try {
    sessionStorage.setItem(storageKey, "1");
  } catch {
    // Storage unavailable: the server still enforces the change.
  }
};

export const clearPasswordChangeRequired = () => {
  try {
    sessionStorage.removeItem(storageKey);
  } catch {
    // Nothing stored.
  }
};

export const passwordChangeRequired = () => {
  try {
    return sessionStorage.getItem(storageKey) === "1";
  } catch {
    return false;
  }
};

// Call after a successful sign-in with the server's response.
export const rememberSignInPasswordState = (data) => {
  if (data?.mustChangePassword) markPasswordChangeRequired();
  else clearPasswordChangeRequired();
  return Boolean(data?.mustChangePassword);
};
