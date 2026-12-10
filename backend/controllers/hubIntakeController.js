import appointmentModel from "../model/appointmentModel.js";
import hubVisitModel from "../model/hubVisitModel.js";

// Phase 5A: the doctor's read-only view of what the hub recorded for one of
// their own hub appointments (check-in, identity method, vitals measured by
// hub staff, patient-reported history, ready time). Staff ids are left out;
// names stay so the doctor knows who measured.
export const getHubIntakeForDoctor = async (req, res) => {
  try {
    const { appointmentId } = req.params;
    if (typeof appointmentId !== "string" || !/^[a-f\d]{24}$/i.test(appointmentId)) {
      return res.status(404).json({ success: false, message: "Appointment not found" });
    }
    const appointment = await appointmentModel
      .findOne({ _id: appointmentId, docId: String(req.doctorId), bookingSource: "hub" })
      .select("_id")
      .lean();
    if (!appointment) {
      return res.status(404).json({ success: false, message: "Appointment not found" });
    }
    const visit = await hubVisitModel
      .findOne({ appointmentId: String(appointment._id) })
      .select("-appliedOps -__v")
      .lean();
    if (!visit) return res.json({ success: true, intake: null });
    res.json({
      success: true,
      intake: {
        checkedInAt: visit.checkIn?.at || null,
        identityMethod: visit.identity?.method || null,
        vitals: (visit.vitals || []).map(({ recordedBy, opId: _opId, receivedAt: _receivedAt, ...reading }) => ({
          ...reading,
          recordedBy: recordedBy?.name || "",
        })),
        history: visit.history?.updatedAt
          ? {
              allergies: visit.history.allergies,
              currentMedicines: visit.history.currentMedicines,
              knownConditions: visit.history.knownConditions,
              reasonForVisit: visit.history.reasonForVisit,
              updatedAt: visit.history.updatedAt,
              recordedBy: visit.history.updatedBy?.name || "",
            }
          : null,
        readyForDoctorAt: visit.readyForDoctor?.at || null,
        discharge: visit.discharge?.at
          ? { at: visit.discharge.at, outcome: visit.discharge.outcome }
          : null,
        checkedInBy: visit.checkIn?.by?.name || "",
      },
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};
