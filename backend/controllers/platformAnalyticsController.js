import appointmentModel from "../model/appointmentModel.js";
import userModel from "../model/userModel.js";
import doctorModel from "../model/doctorModel.js";
import labOrderModel, { labOrderStatuses } from "../model/labOrderModel.js";
import pharmacyOrderModel, { pharmacyOrderStatuses } from "../model/pharmacyOrderModel.js";
import paymentModel from "../model/paymentModel.js";
import { summarizePlatform } from "../utils/platformAnalytics.js";

// Phase 7C. Platform-wide counts and money for administrators
// (analytics:read). Loads only the fields the summary needs, never patient
// identities or clinical content, and caps each load; `truncated` tells the
// page when a cap was reached so figures are known to be incomplete.
export const maxAnalyticsRows = 20000;

export const getPlatformAnalytics = async (req, res) => {
  try {
    const { from, to, timeZone } = req.validQuery;
    const created = { createdAt: { $gte: from, $lt: to } };
    const [appointments, newPatients, labOrders, pharmacyOrders, payments, refundsDue, totals] = await Promise.all([
      appointmentModel
        .find({
          $or: [
            { scheduledAt: { $gte: from, $lt: to } },
            // Older appointments without scheduledAt: by booking time.
            { scheduledAt: { $exists: false }, date: { $gte: from.getTime(), $lt: to.getTime() } },
          ],
        })
        .select(
          "docId docData.name docData.speciality bookingSource consultationType scheduledAt date cancelled approvalStatus isCompleted noShow.party payment paymentStatus paymentProvider amount isInstant followUpOf rescheduleCount"
        )
        .limit(maxAnalyticsRows)
        .lean(),
      userModel.find(created).select("createdAt").limit(maxAnalyticsRows).lean(),
      labOrderModel
        .find(created)
        .select("status payment.status payment.method payment.isTest totalRs")
        .limit(maxAnalyticsRows)
        .lean(),
      pharmacyOrderModel
        .find(created)
        .select("status payment.status payment.method payment.isTest totalRs")
        .limit(maxAnalyticsRows)
        .lean(),
      paymentModel
        .find(created)
        .select("status isTest amountRs")
        .limit(maxAnalyticsRows)
        .lean(),
      paymentModel.countDocuments({ "refund.status": "due" }),
      Promise.all([
        userModel.countDocuments({}),
        doctorModel.countDocuments({}),
        doctorModel.countDocuments({ approvalStatus: "pending" }),
      ]),
    ]);
    const [patients, doctors, doctorsAwaitingReview] = totals;
    res.json({
      success: true,
      analytics: {
        range: { from, to, timeZone },
        truncated: [appointments, newPatients, labOrders, pharmacyOrders, payments].some(
          (rows) => rows.length === maxAnalyticsRows
        ),
        platform: { patients, doctors, doctorsAwaitingReview },
        ...summarizePlatform({
          from,
          to,
          timeZone,
          appointments,
          newPatients,
          labOrders,
          pharmacyOrders,
          payments,
          labStatuses: labOrderStatuses,
          pharmacyStatuses: pharmacyOrderStatuses,
          refundsDue,
        }),
      },
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};
