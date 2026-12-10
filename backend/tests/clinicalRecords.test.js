import assert from "node:assert/strict";
import test from "node:test";
import appointmentModel from "../model/appointmentModel.js";
import clinicalRecordModel from "../model/clinicalRecordModel.js";
import {
  getPatientClinicalRecord,
  saveDoctorClinicalRecord,
  normalizeClinicalRecord,
} from "../controllers/clinicalRecordController.js";

const createResponse = () => ({
  statusCode: 200,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("doctor can save a structured record only after the assigned visit ends", async () => {
  const originalFindAppointment = appointmentModel.findById;
  const originalUpsert = clinicalRecordModel.findOneAndUpdate;
  const appointment = {
    _id: "appointment-1",
    docId: "doctor-1",
    userId: "patient-1",
    approvalStatus: "approved",
    payment: true,
    cancelled: false,
    isCompleted: false,
    meetingEndedAt: new Date(),
  };
  let savedUpdate;
  let upsertCount = 0;
  const originalFindOne = clinicalRecordModel.findOne;
  // No record yet: the first save inserts version 1.
  clinicalRecordModel.findOne = () => ({ lean: async () => null });
  appointmentModel.findById = async () => appointment;
  clinicalRecordModel.findOneAndUpdate = async (_filter, update) => {
    upsertCount += 1;
    savedUpdate = update.$set;
    return { ...update.$set, appointmentId: appointment._id };
  };

  try {
    const response = createResponse();
    await saveDoctorClinicalRecord(
      {
        params: { appointmentId: appointment._id },
        body: {
          docId: "doctor-1",
          diagnosis: "Seasonal allergy",
          notes: "",
          medications: [
            {
              name: "Example medicine",
              strength: "10 mg",
              dosage: "1 tablet",
              frequency: "Once daily",
              duration: "5 days",
              instructions: "",
            },
          ],
          labTests: [{ name: "CBC", instructions: "Morning sample" }],
        },
      },
      response
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.success, true);
    assert.equal(savedUpdate.patientId, "patient-1");
    assert.equal(savedUpdate.doctorId, "doctor-1");
    assert.equal(savedUpdate.medications[0].name, "Example medicine");
    assert.equal(savedUpdate.labTests[0].name, "CBC");
    assert.equal(savedUpdate.version, 1);

    const assignedDoctorResponse = createResponse();
    await saveDoctorClinicalRecord(
      {
        params: { appointmentId: appointment._id },
        body: {
          docId: "another-doctor",
          diagnosis: "Should not save",
          medications: [],
          labTests: [],
        },
      },
      assignedDoctorResponse
    );
    assert.equal(assignedDoctorResponse.statusCode, 404);
    assert.equal(upsertCount, 1);

    appointment.meetingEndedAt = null;
    const notEndedResponse = createResponse();
    await saveDoctorClinicalRecord(
      {
        params: { appointmentId: appointment._id },
        body: {
          docId: "doctor-1",
          diagnosis: "Should not save",
          medications: [],
          labTests: [],
        },
      },
      notEndedResponse
    );
    assert.equal(notEndedResponse.statusCode, 403);
    assert.equal(notEndedResponse.body.success, false);
    assert.equal(upsertCount, 1);
  } finally {
    appointmentModel.findById = originalFindAppointment;
    clinicalRecordModel.findOneAndUpdate = originalUpsert;
    clinicalRecordModel.findOne = originalFindOne;
  }
});

test("patient can only retrieve their own appointment's clinical record", async () => {
  const originalFindAppointment = appointmentModel.findById;
  const originalFindRecord = clinicalRecordModel.findOne;
  appointmentModel.findById = async () => ({
    _id: "appointment-1",
    userId: "patient-1",
  });
  clinicalRecordModel.findOne = async () => ({ diagnosis: "Private record" });

  try {
    const allowedResponse = createResponse();
    await getPatientClinicalRecord(
      {
        params: { appointmentId: "appointment-1" },
        body: { userId: "patient-1" },
      },
      allowedResponse
    );
    assert.equal(allowedResponse.body.record.diagnosis, "Private record");

    const deniedResponse = createResponse();
    await getPatientClinicalRecord(
      {
        params: { appointmentId: "appointment-1" },
        body: { userId: "other-patient" },
      },
      deniedResponse
    );
    assert.equal(deniedResponse.statusCode, 404);
    assert.equal(deniedResponse.body.record, undefined);
  } finally {
    appointmentModel.findById = originalFindAppointment;
    clinicalRecordModel.findOne = originalFindRecord;
  }
});

test("clinical record validation rejects incomplete medication instructions", () => {
  assert.deepEqual(
    normalizeClinicalRecord({
      diagnosis: "",
      notes: "",
      medications: [
        {
          name: "Example medicine",
          dosage: "1",
          frequency: "",
          duration: "5 days",
        },
      ],
      labTests: [],
    }),
    {
      error: "Each medicine needs a name, dosage, frequency, and duration",
    }
  );
});
