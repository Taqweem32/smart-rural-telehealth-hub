// Phase 6A: rules for laboratory orders, shared by the patient, lab and
// doctor controllers.

// Lab-side status changes: target status -> statuses it may come from.
export const labTransitions = Object.freeze({
  "sample-collected": ["booked"],
  processing: ["sample-collected"],
  cancelled: ["booked", "sample-collected"],
});

// A report can be uploaded once a sample exists, also as an amendment after
// a report was published (the new version needs publishing again).
export const reportUploadStatuses = ["sample-collected", "processing", "report-ready"];

export const maxTestsPerOrder = 20;
export const maxBookingDaysAhead = 30;

const dayKey = (date, timeZone) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);

// The collection day must be today or within the next 30 days (lab's time zone).
export const collectionDayAllowed = (day, now = new Date(), timeZone = "Asia/Karachi") => {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const today = dayKey(now, timeZone);
  const last = dayKey(new Date(now.getTime() + maxBookingDaysAhead * 24 * 60 * 60 * 1000), timeZone);
  return day >= today && day <= last;
};

export const latestPublishedReport = (order) =>
  [...(order.reports || [])].reverse().find((report) => report.publishedAt) || null;

export const pendingReport = (order) => {
  const last = order.reports?.[order.reports.length - 1];
  return last && !last.publishedAt ? last : null;
};

const reportSummary = (report) =>
  report
    ? {
        version: report.version,
        contentType: report.contentType,
        sizeBytes: report.sizeBytes,
        note: report.note || "",
        uploadedAt: report.uploadedAt,
        publishedAt: report.publishedAt || null,
      }
    : null;

const baseOrder = (order) => ({
  _id: String(order._id),
  providerId: String(order.providerId),
  providerName: order.providerName,
  patientName: order.patient?.kind === "dependent" ? order.patient.name : "",
  tests: (order.tests || []).map(({ testId, name, code, sampleType, priceRs }) => ({
    testId,
    name,
    code,
    sampleType,
    priceRs,
  })),
  testsTotalRs: order.testsTotalRs,
  homeCollectionFeeRs: order.homeCollectionFeeRs || 0,
  totalRs: order.totalRs,
  referral: order.referral?.appointmentId
    ? {
        appointmentId: order.referral.appointmentId,
        doctorName: order.referral.doctorName || "",
        requestedTests: order.referral.requestedTests || [],
      }
    : null,
  collection: {
    method: order.collection?.method,
    date: order.collection?.date,
    window: order.collection?.window,
    collectedAt: order.collection?.collectedAt || null,
  },
  status: order.status,
  paymentStatus: order.payment?.status || "unpaid",
  paymentMethod: order.payment?.method === "online" ? (order.payment.isTest ? "online-test" : "online") : order.payment?.status === "paid" ? "cash" : "",
  cancellation: order.status === "cancelled"
    ? { at: order.cancellation?.at || null, by: order.cancellation?.by?.role || "", reason: order.cancellation?.reason || "" }
    : null,
  createdAt: order.createdAt,
});

// What the patient sees: only published report versions.
export const orderForPatient = (order) => {
  const published = latestPublishedReport(order);
  return {
    ...baseOrder(order),
    shareWithDoctor: Boolean(order.shareWithDoctor),
    collectionAddress: order.collection?.method === "home" ? order.collection.address : null,
    report: reportSummary(published),
    amended: (order.reports || []).filter((report) => report.publishedAt).length > 1,
    newReport: Boolean(published && (!order.reportSeenAt || order.reportSeenAt < published.publishedAt)),
  };
};

// What the lab sees: every version (without storage ids) and the history.
export const orderForLab = (order) => ({
  ...baseOrder(order),
  patientName: order.patient?.name || "",
  patientKind: order.patient?.kind || "self",
  accountName: order.patient?.accountName || "",
  patientPhone: order.patient?.phone || "",
  collectionAddress: order.collection?.method === "home" ? order.collection.address : null,
  collectedBy: order.collection?.collectedBy?.name || "",
  reports: (order.reports || []).map((report) => ({
    ...reportSummary(report),
    uploadedBy: report.uploadedBy?.name || "",
    publishedBy: report.publishedBy?.name || "",
  })),
  statusHistory: (order.statusHistory || []).map(({ status, at, by, note }) => ({
    status,
    at,
    by: by?.name || by?.role || "",
    note: note || "",
  })),
  payment: {
    status: order.payment?.status || "unpaid",
    method: order.payment?.method === "online" ? (order.payment.isTest ? "online-test" : "online") : order.payment?.status === "paid" ? "cash" : "",
    recordedAt: order.payment?.recordedAt || null,
    recordedBy: order.payment?.recordedBy?.name || "",
  },
});

// What the referring doctor sees (only when the patient shares it).
export const orderForDoctor = (order) => {
  const published = latestPublishedReport(order);
  return {
    _id: String(order._id),
    providerName: order.providerName,
    tests: (order.tests || []).map(({ name, code }) => ({ name, code })),
    status: order.status,
    report: reportSummary(published),
    amended: (order.reports || []).filter((report) => report.publishedAt).length > 1,
  };
};

const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const hoursBetween = (start, end) =>
  start && end ? Math.round(((new Date(end) - new Date(start)) / 3600000) * 10) / 10 : null;

// Lab dashboard: counts, money recorded and turnaround. No patient details.
export const summarizeLabOrders = (orders, timeZone = "Asia/Karachi") => {
  const totals = {
    orders: orders.length,
    booked: 0,
    sampleCollected: 0,
    processing: 0,
    reportReady: 0,
    cancelled: 0,
    homeCollection: 0,
    fromDoctorReferral: 0,
    paid: 0,
    paidRs: 0,
    paidOnlineRs: 0,
    testPayments: 0,
    awaitingVerification: 0,
  };
  const statusKey = {
    booked: "booked",
    "sample-collected": "sampleCollected",
    processing: "processing",
    "report-ready": "reportReady",
    cancelled: "cancelled",
  };
  const bookedToReport = [];
  const collectedToReport = [];
  const byTest = new Map();
  const byDay = new Map();
  for (const order of orders) {
    totals[statusKey[order.status]] += 1;
    if (order.collection?.method === "home") totals.homeCollection += 1;
    if (order.referral?.appointmentId) totals.fromDoctorReferral += 1;
    // Phase 7B: paidRs is cash recorded by staff; paidOnlineRs is real online
    // payments; test payments move no money and are only counted.
    if (order.payment?.status === "paid" && order.payment.isTest) {
      totals.testPayments += 1;
    } else if (order.payment?.status === "paid") {
      totals.paid += 1;
      if (order.payment.method === "online") totals.paidOnlineRs += order.totalRs || 0;
      else totals.paidRs += order.totalRs || 0;
    }
    if (pendingReport(order)) totals.awaitingVerification += 1;
    const firstPublished = (order.reports || []).find((report) => report.publishedAt)?.publishedAt;
    if (firstPublished) {
      bookedToReport.push(hoursBetween(order.createdAt, firstPublished));
      if (order.collection?.collectedAt) {
        collectedToReport.push(hoursBetween(order.collection.collectedAt, firstPublished));
      }
    }
    if (order.status !== "cancelled") {
      for (const test of order.tests || []) {
        const row = byTest.get(test.name) || { name: test.name, count: 0 };
        row.count += 1;
        byTest.set(test.name, row);
      }
    }
    const day = dayKey(new Date(order.createdAt), timeZone);
    const dayRow = byDay.get(day) || { day, orders: 0, reports: 0 };
    dayRow.orders += 1;
    if (firstPublished) dayRow.reports += 1;
    byDay.set(day, dayRow);
  }
  return {
    totals,
    medians: {
      bookingToReportHours: median(bookedToReport.filter((value) => value !== null)),
      collectionToReportHours: median(collectedToReport.filter((value) => value !== null)),
      samples: bookedToReport.length,
    },
    topTests: [...byTest.values()].sort((first, second) => second.count - first.count).slice(0, 10),
    byDay: [...byDay.values()].sort((first, second) => first.day.localeCompare(second.day)),
  };
};
