import assert from "node:assert/strict";
import test from "node:test";
import jwt from "jsonwebtoken";
import hubModel from "../model/hubModel.js";
import doctorModel from "../model/doctorModel.js";
import appointmentModel from "../model/appointmentModel.js";
import { listHubs } from "../controllers/hubController.js";
import { createHubStaff } from "../controllers/adminController.js";
import {
  bookForPatient,
  createPatientRoomToken,
  submitHubReview,
} from "../controllers/hubStaffController.js";
import hubStaffModel from "../model/hubStaffModel.js";
import hubReviewModel from "../model/hubReviewModel.js";
import authHubStaff from "../middleware/authHubStaff.js";
import { getMeetingAccess } from "../utils/meetingAccess.js";

const createResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("public hub search returns only active listings ordered by distance", async () => {
  const originalFind = hubModel.find;
  const originalReviewAggregate = hubReviewModel.aggregate;
  let filter;
  hubModel.find = (query) => {
    filter = query;
    return {
      select() {
        return {
          lean: async () => [
            {
              _id: "far",
              location: { latitude: 1, longitude: 1 },
            },
            {
              _id: "near",
              location: { latitude: 0.1, longitude: 0.1 },
            },
          ],
        };
      },
    };
  };
  hubReviewModel.aggregate = async () => [
    { _id: "near", ratingAverage: 4.5, ratingCount: 2 },
  ];

  try {
    const response = createResponse();
    await listHubs(
      { query: { latitude: "0", longitude: "0", search: "clinic" } },
      response
    );
    assert.equal(response.body.success, true);
    assert.deepEqual(filter, {
      active: true,
      $or: [
        { name: /clinic/i },
        { "address.city": /clinic/i },
        { "address.region": /clinic/i },
        { "address.line1": /clinic/i },
        { services: /clinic/i },
      ],
    });
    assert.equal(response.body.hubs[0]._id, "near");
    assert.ok(response.body.hubs[0].distanceKm < response.body.hubs[1].distanceKm);
  } finally {
    hubModel.find = originalFind;
    hubReviewModel.aggregate = originalReviewAggregate;
  }
});

test("admin can create hub-scoped staff credentials with a hashed password", async () => {
  const originalExists = hubModel.exists;
  const originalCreate = hubStaffModel.create;
  let staffData;
  hubModel.exists = async (filter) =>
    filter._id === "hub-1" && filter.active === true;
  hubStaffModel.create = async (data) => {
    staffData = data;
    return { _id: "staff-1", ...data };
  };

  try {
    const response = createResponse();
    await createHubStaff(
      {
        body: {
          hubId: "hub-1",
          name: "Hub receptionist",
          email: "STAFF@example.com",
          password: "hub-password",
        },
      },
      response
    );
    assert.equal(response.statusCode, 201);
    assert.equal(response.body.success, true);
    assert.equal(staffData.hubId, "hub-1");
    assert.equal(staffData.email, "staff@example.com");
    assert.equal(await (await import("bcrypt")).default.compare("hub-password", staffData.password), true);
    // Phase 8A: the admin chose this password, so it must be changed at first sign-in.
    assert.equal(staffData.mustChangePassword, true);
  } finally {
    hubModel.exists = originalExists;
    hubStaffModel.create = originalCreate;
  }
});

test("hub staff authentication binds requests to the assigned active hub", async () => {
  const originalStaffFindOne = hubStaffModel.findOne;
  const originalHubFindOne = hubModel.findOne;
  const originalSecret = process.env.JWT_SECRET;
  const secret = "hub-auth-test";
  process.env.JWT_SECRET = secret;
  let staffFilter;
  let hubFilter;
  hubStaffModel.findOne = (filter) => {
    staffFilter = filter;
    return {
      select: async () => ({
        _id: "staff-1",
        hubId: "hub-1",
        name: "Staff",
      }),
    };
  };
  hubModel.findOne = async (filter) => {
    hubFilter = filter;
    return { _id: "hub-1", active: true };
  };

  try {
    const req = {
      headers: {
        htoken: jwt.sign(
          { id: "staff-1", role: "hub-staff" },
          process.env.JWT_SECRET
        ),
      },
      body: {},
    };
    const response = createResponse();
    let nextCalled = false;
    await authHubStaff(req, response, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);
    assert.deepEqual(staffFilter, { _id: "staff-1", active: true });
    assert.deepEqual(hubFilter, { _id: "hub-1", active: true });
    assert.equal(req.body.hubId, "hub-1");
  } finally {
    hubStaffModel.findOne = originalStaffFindOne;
    hubModel.findOne = originalHubFindOne;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test("hub staff booking creates a scoped appointment without a patient login account", async () => {
  const originalDoctorFindById = doctorModel.findById;
  const originalDoctorUpdateOne = doctorModel.updateOne;
  const originalAppointmentFind = appointmentModel.find;
  const originalAppointmentCreate = appointmentModel.create;
  let savedAppointment;
  doctorModel.findById = () => ({
    select: async () => ({
      _id: "doctor-1",
      approvalStatus: "approved",
      available: true,
      fee: 3000,
      slotReservations: {},
      slots_booked: {},
      toObject() {
        return {
          _id: "doctor-1",
          name: "Doctor",
          slots_booked: {},
          slotReservations: {},
          reservedMeetingMinutes: [],
        };
      },
    }),
  });
  doctorModel.updateOne = async () => ({ matchedCount: 1 });
  appointmentModel.find = async () => [];
  appointmentModel.create = async (appointment) => {
    savedAppointment = appointment;
    return { ...appointment, _id: "appointment-1" };
  };

  try {
    const appointmentDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const slotDate = `${appointmentDate.getUTCDate()}_${appointmentDate.getUTCMonth() + 1}_${appointmentDate.getUTCFullYear()}`;
    const response = createResponse();
    await bookForPatient(
      {
        body: {
          name: "Walk-in patient",
          phone: "03001234567",
          docId: "doctor-1",
          slotDate,
          slotTime: "10:00",
          timeZone: "UTC",
        },
        hub: { _id: "hub-1" },
      },
      response
    );
    assert.equal(response.statusCode, 201);
    assert.equal(response.body.success, true);
    assert.equal(savedAppointment.bookingSource, "hub");
    assert.equal(savedAppointment.hubId, "hub-1");
    assert.equal(savedAppointment.userData.name, "Walk-in patient");
    assert.equal(savedAppointment.userData.phone, "03001234567");
    assert.match(savedAppointment.userId, /^hub-patient-/);
  } finally {
    doctorModel.findById = originalDoctorFindById;
    doctorModel.updateOne = originalDoctorUpdateOne;
    appointmentModel.find = originalAppointmentFind;
    appointmentModel.create = originalAppointmentCreate;
  }
});

test("hub patient meeting access is restricted to the assigned appointment and hub", async () => {
  const originalFindById = appointmentModel.findById;
  const appointment = {
    _id: "appointment-1",
    userId: "hub-patient-1",
    docId: "doctor-1",
    bookingSource: "hub",
    hubId: "hub-1",
    approvalStatus: "approved",
    payment: true,
    cancelled: false,
    isCompleted: false,
  };
  appointmentModel.findById = async () => appointment;
  const hubPatient = {
    id: "hub-patient-1",
    role: "patient",
    meetingScope: "hub-patient",
    appointmentId: "appointment-1",
    hubId: "hub-1",
  };

  try {
    assert.equal(
      await getMeetingAccess("appointment-1", hubPatient),
      appointment
    );
    await assert.rejects(
      getMeetingAccess("appointment-1", { ...hubPatient, hubId: "another-hub" }),
      /Appointment not found/
    );
    await assert.rejects(
      getMeetingAccess("another-appointment", hubPatient),
      /Appointment not found/
    );
  } finally {
    appointmentModel.findById = originalFindById;
  }
});

test("hub patient room token can be issued only during a paid approved visit window", async () => {
  const originalFindOne = appointmentModel.findOne;
  const originalSecret = process.env.JWT_SECRET;
  const appointment = {
    _id: "appointment-2",
    userId: "hub-patient-2",
    approvalStatus: "approved",
    payment: true,
    cancelled: false,
    isCompleted: false,
    scheduledAt: new Date(Date.now() + 5 * 60 * 1000),
  };
  process.env.JWT_SECRET = "hub-workflow-test";
  appointmentModel.findOne = async () => appointment;

  try {
    const response = createResponse();
    await createPatientRoomToken(
      {
        body: { appointmentId: "appointment-2" },
        hub: { _id: "hub-2" },
      },
      response
    );
    assert.equal(response.body.success, true);
    const claims = jwt.verify(response.body.accessToken, process.env.JWT_SECRET);
    assert.equal(claims.id, appointment.userId);
    assert.equal(claims.appointmentId, appointment._id);
    assert.equal(claims.hubId, "hub-2");
    assert.equal(claims.meetingScope, "hub-patient");
  } finally {
    appointmentModel.findOne = originalFindOne;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test("hub reviews require patient consent and a completed appointment at that hub", async () => {
  const originalFindOne = appointmentModel.findOne;
  const originalCreate = hubReviewModel.create;
  let appointmentQueryCount = 0;
  let savedReview;
  appointmentModel.findOne = async () => {
    appointmentQueryCount += 1;
    return {
      _id: "appointment-3",
      isCompleted: true,
      bookingSource: "hub",
      hubId: "hub-3",
    };
  };
  hubReviewModel.create = async (review) => {
    savedReview = review;
    return review;
  };

  try {
    const noConsentResponse = createResponse();
    await submitHubReview(
      {
        body: { appointmentId: "appointment-3", rating: 5, patientConsent: false },
        hub: { _id: "hub-3" },
      },
      noConsentResponse
    );
    assert.equal(noConsentResponse.statusCode, 400);
    assert.equal(appointmentQueryCount, 0);

    const response = createResponse();
    await submitHubReview(
      {
        body: {
          appointmentId: "appointment-3",
          rating: 4,
          comment: "Helpful service",
          patientConsent: true,
        },
        hub: { _id: "hub-3" },
      },
      response
    );
    assert.equal(response.statusCode, 201);
    assert.equal(response.body.success, true);
    assert.equal(savedReview.rating, 4);
    assert.equal(savedReview.hubId, "hub-3");
    assert.equal(savedReview.appointmentId, "appointment-3");
    assert.equal(savedReview.comment, "Helpful service");
    assert.equal(appointmentQueryCount, 1);
  } finally {
    appointmentModel.findOne = originalFindOne;
    hubReviewModel.create = originalCreate;
  }
});
