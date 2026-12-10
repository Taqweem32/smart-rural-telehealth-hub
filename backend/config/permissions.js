// Role-based access control for platform administrators.
// Add a permission here, grant it to roles, then guard routes with
// requirePermission("<permission>"). See docs/architecture.md ("Admin accounts and RBAC").

export const permissions = Object.freeze({
  dashboardRead: "dashboard:read",
  doctorsRead: "doctors:read",
  doctorsWrite: "doctors:write",
  doctorsReview: "doctors:review",
  appointmentsRead: "appointments:read",
  appointmentsCancel: "appointments:cancel",
  hubsRead: "hubs:read",
  hubsWrite: "hubs:write",
  hubStaffWrite: "hub-staff:write",
  providersRead: "providers:read",
  providersWrite: "providers:write",
  reviewsRead: "reviews:read",
  reviewsModerate: "reviews:moderate",
  // Health forum: read questions/answers (asker never shown) and hide posts.
  // Not given to viewers: questions hold patient-written health details.
  forumRead: "forum:read",
  forumModerate: "forum:moderate",
  auditRead: "audit:read",
  // Phase 7B: payment ledger; recording a refund made outside the platform.
  paymentsRead: "payments:read",
  paymentsRefund: "payments:refund",
  // Phase 7C: platform-wide counts and money totals (no patient identities).
  analyticsRead: "analytics:read",
  // Phase A7: AI assistant totals (no chat content) and test question runs.
  // Running tests uses the AI providers' free quota; reviewing records a
  // Pass/Fail verdict on a test answer (made-up questions, no patient data).
  assistantRead: "assistant:read",
  assistantEvaluate: "assistant:evaluate",
  assistantReview: "assistant:review",
  // Look up which roles use an email (accounts registry). Not for viewers.
  accountsRead: "accounts:read",
  adminsManage: "admins:manage",
});

const all = Object.values(permissions);
const readOnly = [
  permissions.dashboardRead,
  permissions.doctorsRead,
  permissions.appointmentsRead,
  permissions.hubsRead,
  permissions.providersRead,
  permissions.reviewsRead,
  permissions.paymentsRead,
  permissions.analyticsRead,
  permissions.assistantRead,
];

export const adminRolePermissions = Object.freeze({
  // Full control, including managing other administrator accounts.
  super_admin: all,
  // Day-to-day operations; cannot manage administrators.
  admin: all.filter((permission) => permission !== permissions.adminsManage),
  // Monitoring only; no changes.
  viewer: readOnly,
  // Phase A7: e.g. the project supervisor. Reviews the assistant's test
  // answers and sees its totals; nothing else (no patient pages).
  assistant_reviewer: [permissions.assistantRead, permissions.assistantReview],
});

export const adminRoles = Object.keys(adminRolePermissions);

export const permissionsForAdminRole = (role) => adminRolePermissions[role] || [];
