import assert from "node:assert/strict";
import test from "node:test";
import bcrypt from "bcrypt";
import { v2 as cloudinary } from "cloudinary";
import doctorModel from "../model/doctorModel.js";
import appointmentModel from "../model/appointmentModel.js";
import { deleteDoctor, reviewDoctor } from "../controllers/adminController.js";
import { bookAppointment } from "../controllers/userController.js";
import {
  doctorList,
  loginDoctor,
  registerDoctor,
} from "../controllers/doctorController.js";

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

test("public doctor list only requests approved and legacy doctor profiles", async () => {
  const originalFind = doctorModel.find;
  let filter;
  doctorModel.find = (query) => {
    filter = query;
    return {
      select: async () => [{ _id: "approved-doctor" }],
    };
  };

  try {
    const response = createResponse();
    await doctorList({}, response);
    assert.equal(response.body.success, true);
    assert.deepEqual(filter, {
      $or: [
        { approvalStatus: "approved" },
        { approvalStatus: { $exists: false } },
      ],
    });
  } finally {
    doctorModel.find = originalFind;
  }
});

test("patients cannot book a pending doctor even if the profile is marked available", async () => {
  const originalFindById = doctorModel.findById;
  const originalAppointmentFind = appointmentModel.find;
  let appointmentLookupCalled = false;
  doctorModel.findById = () => ({
    select: async () => ({
      approvalStatus: "pending",
      available: true,
    }),
  });
  appointmentModel.find = async () => {
    appointmentLookupCalled = true;
    return [];
  };

  try {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const slotDate = `${tomorrow.getDate()}_${tomorrow.getMonth() + 1}_${tomorrow.getFullYear()}`;
    const response = createResponse();
    await bookAppointment(
      {
        body: {
          userId: "patient-1",
          docId: "doctor-1",
          slotDate,
          slotTime: "10:00",
          timeZone: "UTC",
        },
      },
      response
    );
    assert.equal(response.body.success, false);
    assert.match(response.body.message, /not available/i);
    assert.equal(appointmentLookupCalled, false);
  } finally {
    doctorModel.findById = originalFindById;
    appointmentModel.find = originalAppointmentFind;
  }
});

test("pending doctors cannot log in before admin review", async () => {
  const originalFindOne = doctorModel.findOne;
  const originalSecret = process.env.JWT_SECRET;
  const password = await bcrypt.hash("doctor-password", 4);
  process.env.JWT_SECRET = "doctor-onboarding-test";
  doctorModel.findOne = async () => ({
    password,
    approvalStatus: "pending",
  });

  try {
    const response = createResponse();
    await loginDoctor(
      { body: { email: "doctor@example.com", password: "doctor-password" } },
      response
    );
    assert.equal(response.body.success, false);
    assert.match(response.body.message, /awaiting admin approval/i);
  } finally {
    doctorModel.findOne = originalFindOne;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test("doctor registration requires a profile image and does not create an account without one", async () => {
  const originalExists = doctorModel.exists;
  let duplicateCheckCount = 0;
  doctorModel.exists = async () => {
    duplicateCheckCount += 1;
    return false;
  };

  try {
    const response = createResponse();
    await registerDoctor(
      {
        body: {
          name: "New Doctor",
          email: "doctor@example.com",
          password: "doctor-password",
          speciality: "General physician",
          experience: "1 Year",
          about: "Doctor profile",
          fee: "2000",
          degree: "MBBS",
          address: JSON.stringify({ line1: "Clinic", line2: "" }),
        },
      },
      response
    );
    assert.equal(response.body.success, false);
    assert.equal(duplicateCheckCount, 0);
  } finally {
    doctorModel.exists = originalExists;
  }
});

test("doctor self-registration creates a pending, unavailable profile", async () => {
  const originalExists = doctorModel.exists;
  const originalSave = doctorModel.prototype.save;
  const originalUpload = cloudinary.uploader.upload;
  let savedDoctor;
  doctorModel.exists = async () => false;
  doctorModel.prototype.save = async function () {
    savedDoctor = this;
    return this;
  };
  cloudinary.uploader.upload = async () => ({
    secure_url: "https://example.com/doctor.png",
  });

  try {
    const response = createResponse();
    await registerDoctor(
      {
        body: {
          name: "New Doctor",
          email: "DOCTOR@example.com",
          password: "doctor-password",
          speciality: "General physician",
          experience: "1 Year",
          about: "Doctor profile",
          fee: "2000",
          degree: "MBBS",
          gender: "Not specified",
          languages: "English, Urdu",
          address: JSON.stringify({ line1: "Clinic", line2: "" }),
        },
        file: { path: "doctor-image.png" },
      },
      response
    );
    assert.equal(response.body.success, true);
    assert.equal(savedDoctor.approvalStatus, "pending");
    assert.equal(savedDoctor.available, false);
    assert.equal(savedDoctor.email, "doctor@example.com");
    assert.deepEqual(savedDoctor.languages, ["English", "Urdu"]);
    assert.equal(
      await bcrypt.compare("doctor-password", savedDoctor.password),
      true
    );
  } finally {
    doctorModel.exists = originalExists;
    doctorModel.prototype.save = originalSave;
    cloudinary.uploader.upload = originalUpload;
  }
});

test("admin approval makes a doctor profile available", async () => {
  const originalFindById = doctorModel.findById;
  const originalFindByIdAndUpdate = doctorModel.findByIdAndUpdate;
  let updateDocument;
  doctorModel.findById = () => ({
    select: async () => ({ _id: "doctor-1", approvalStatus: "pending" }),
  });
  doctorModel.findByIdAndUpdate = (_id, update) => {
    updateDocument = update;
    return {
      select: async () => ({
        _id: "doctor-1",
        ...update,
      }),
    };
  };

  try {
    const response = createResponse();
    await reviewDoctor(
      { body: { docId: "doctor-1", status: "approved" } },
      response
    );
    assert.equal(response.body.success, true);
    assert.equal(updateDocument.approvalStatus, "approved");
    assert.equal(updateDocument.available, true);
  } finally {
    doctorModel.findById = originalFindById;
    doctorModel.findByIdAndUpdate = originalFindByIdAndUpdate;
  }
});

test("admin cannot delete a doctor who has active appointments", async () => {
  const originalFindById = doctorModel.findById;
  const originalFindByIdAndDelete = doctorModel.findByIdAndDelete;
  const originalCountDocuments = appointmentModel.countDocuments;
  let deleteCalled = false;
  doctorModel.findById = async () => ({ _id: "doctor-1" });
  doctorModel.findByIdAndDelete = async () => {
    deleteCalled = true;
  };
  appointmentModel.countDocuments = async () => 1;

  try {
    const response = createResponse();
    await deleteDoctor({ body: { docId: "doctor-1" } }, response);
    assert.equal(response.body.success, false);
    assert.match(response.body.message, /active appointments/i);
    assert.equal(deleteCalled, false);
  } finally {
    doctorModel.findById = originalFindById;
    doctorModel.findByIdAndDelete = originalFindByIdAndDelete;
    appointmentModel.countDocuments = originalCountDocuments;
  }
});
