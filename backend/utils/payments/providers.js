// Phase 7B. Payment provider interface.
//
// A provider is an object:
//   name        short id stored on payments ("demo", later e.g. "jazzcash")
//   label       shown to patients
//   isTest      true when no real money can move
//   createCheckout(payment) -> { kind, ... }   what the browser needs next
//                 ("demo" = show the test screen; a real gateway would
//                 return { kind: "redirect", url } or hosted-form fields)
//   parseWebhook(req) -> { paymentId, outcome: "paid" | "failed",
//                 providerReference, reason }  or null if the request is not
//                 genuine (a real gateway must verify its signature here)
//
// No real gateway (JazzCash, Easypaisa, bank card acquirer, ...) is
// integrated: each needs a merchant account, credentials in backend/.env and
// a tested callback. Until then the only provider is the local test
// provider, and only when PAYMENT_MODE=demo outside production.

const demoProvider = Object.freeze({
  name: "demo",
  label: "Test payment",
  isTest: true,
  createCheckout: (payment) => ({ kind: "demo", paymentId: String(payment._id) }),
  // The test provider has no callbacks; its result comes from the
  // patient's choice on the test screen (see completeDemoPayment).
  parseWebhook: () => null,
});

const registered = new Map();

// For a real gateway module to call at startup once its credentials load.
export const registerPaymentProvider = (provider) => {
  registered.set(provider.name, provider);
};

export const demoPaymentsAllowed = () =>
  process.env.PAYMENT_MODE === "demo" && process.env.NODE_ENV !== "production";

export const getActivePaymentProvider = () => {
  const [first] = registered.values();
  if (first) return first;
  return demoPaymentsAllowed() ? demoProvider : null;
};

export const getPaymentProvider = (name) =>
  registered.get(name) || (name === "demo" && demoPaymentsAllowed() ? demoProvider : null);

export const paymentOptionsView = () => {
  const provider = getActivePaymentProvider();
  return provider
    ? { available: true, provider: { name: provider.name, label: provider.label, isTest: provider.isTest } }
    : { available: false, provider: null };
};

// Test hook.
export const clearRegisteredPaymentProviders = () => registered.clear();
