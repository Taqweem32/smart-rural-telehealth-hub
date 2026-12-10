// Phase 7B. How a paid lab or pharmacy order says it was paid ("" = unpaid).
export const paidLabel = (order) => {
  if (order.paymentStatus !== "paid") return "";
  if (order.paymentMethod === "online-test") return "Paid (test payment)";
  if (order.paymentMethod === "online") return "Paid online";
  return "Paid";
};
