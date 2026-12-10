import assert from "node:assert/strict";
import test from "node:test";
import appointmentMessageModel from "../model/appointmentMessageModel.js";
import appointmentModel from "../model/appointmentModel.js";
import doctorModel from "../model/doctorModel.js";
import { getMeetingHistory } from "../controllers/meetingController.js";

test("serves completed appointment history only to its patient or assigned doctor", async () => {
  const originals = {
    findAppointment: appointmentModel.findById,
    findDoctor: doctorModel.findById,
    findMessages: appointmentMessageModel.find,
  };
  const appointment = {
    _id: "appointment-1",
    userId: "patient-1",
    docId: "doctor-1",
    isCompleted: true,
    cancelled: false,
    slotDate: "12_01_2025",
    slotTime: "10:00",
    userData: { name: "Patient" },
    docData: { name: "Doctor", speciality: "Family Medicine", image: "" },
  };
  const storedMessages = [
    {
      _id: "message-1",
      appointmentId: appointment._id,
      senderId: "doctor-1",
      senderRole: "doctor",
      senderName: "Doctor",
      text: "Follow up if symptoms continue.",
      createdAt: new Date("2025-01-12T10:30:00Z"),
    },
  ];

  appointmentModel.findById = async (id) =>
    id === appointment._id ? appointment : null;
  doctorModel.findById = () => ({
    select: async () => ({ approvalStatus: "approved" }),
  });
  appointmentMessageModel.find = () => ({
    sort() {
      return this;
    },
    skip() {
      return this;
    },
    limit: async () => storedMessages,
  });

  const invoke = async (participant, query = {}) => {
    const response = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };
    await getMeetingHistory(
      {
        params: { appointmentId: appointment._id },
        query,
        meetingParticipant: participant,
      },
      response
    );
    return response;
  };

  try {
    const patientResponse = await invoke({ id: "patient-1", role: "patient" });
    assert.equal(patientResponse.statusCode, 200);
    assert.equal(patientResponse.body.messages[0].text, storedMessages[0].text);
    assert.equal(patientResponse.body.appointment.docData.name, "Doctor");

    const doctorResponse = await invoke({ id: "doctor-1", role: "doctor" });
    assert.equal(doctorResponse.statusCode, 200);

    const strangerResponse = await invoke({
      id: "unrelated-patient",
      role: "patient",
    });
    assert.equal(strangerResponse.statusCode, 404);
    assert.equal(strangerResponse.body.success, false);

    const hubTokenResponse = await invoke({
      id: "patient-1",
      role: "patient",
      meetingScope: "hub-patient",
      appointmentId: appointment._id,
      hubId: "hub-1",
    });
    assert.equal(hubTokenResponse.statusCode, 403);

    const invalidOffsetResponse = await invoke(
      { id: "patient-1", role: "patient" },
      { offset: "-1" }
    );
    assert.equal(invalidOffsetResponse.statusCode, 400);
  } finally {
    appointmentModel.findById = originals.findAppointment;
    doctorModel.findById = originals.findDoctor;
    appointmentMessageModel.find = originals.findMessages;
  }
});
