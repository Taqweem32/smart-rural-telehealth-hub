import assert from "node:assert/strict";
import test from "node:test";
import doctorModel from "../model/doctorModel.js";
import appointmentModel from "../model/appointmentModel.js";
import createAppointment from "../utils/createAppointment.js";

const futureSlotDate = () => {
  const date = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
  return `${date.getUTCDate()}_${date.getUTCMonth() + 1}_${date.getUTCFullYear()}`;
};

const stubBooking = ({ existingAppointments, bookedSlots = {} }) => {
  const originals = {
    findById: doctorModel.findById,
    updateOne: doctorModel.updateOne,
    find: appointmentModel.find,
    create: appointmentModel.create,
  };
  const doctor = {
    _id: "doc-1",
    available: true,
    approvalStatus: "approved",
    fee: 1500,
    slots_booked: bookedSlots,
    slotReservations: {},
    toObject() {
      return { _id: "doc-1", name: "Dr. Test", fee: 1500 };
    },
  };
  doctorModel.findById = () => ({ select: async () => doctor });
  doctorModel.updateOne = async () => ({ matchedCount: 1 });
  appointmentModel.find = async () => existingAppointments;
  appointmentModel.create = async (data) => ({ _id: "apt-new", ...data });
  return () => {
    doctorModel.findById = originals.findById;
    doctorModel.updateOne = originals.updateOne;
    appointmentModel.find = originals.find;
    appointmentModel.create = originals.create;
  };
};

test("same wall-clock time in another time zone is not treated as a conflict", async () => {
  const slotDate = futureSlotDate();
  // A Karachi patient already holds 10:00 PKT (05:00 UTC). The stored
  // slots_booked entry for this date says "10:00" but that is a different
  // moment from 10:00 in London.
  const restore = stubBooking({
    existingAppointments: [],
    bookedSlots: { [slotDate]: ["10:00"] },
  });
  try {
    const result = await createAppointment({
      userId: "patient-2",
      userData: { name: "Patient Two" },
      docId: "doc-1",
      slotDate,
      slotTime: "10:00",
      timeZone: "Europe/London",
    });
    assert.equal(result.success, true, result.message);
  } finally {
    restore();
  }
});

test("an appointment at the same absolute moment is rejected", async () => {
  const slotDate = futureSlotDate();
  const restore = stubBooking({ existingAppointments: [] });
  try {
    const first = await createAppointment({
      userId: "patient-1",
      userData: { name: "Patient One" },
      docId: "doc-1",
      slotDate,
      slotTime: "10:00",
      timeZone: "Asia/Karachi",
    });
    assert.equal(first.success, true, first.message);
    appointmentModel.find = async () => [
      { scheduledAt: first.appointment.scheduledAt, slotTime: "10:00" },
    ];
    const clash = await createAppointment({
      userId: "patient-2",
      userData: { name: "Patient Two" },
      docId: "doc-1",
      slotDate,
      slotTime: "10:15",
      timeZone: "Asia/Karachi",
    });
    assert.equal(clash.success, false);
    assert.match(clash.message, /overlaps/);
  } finally {
    restore();
  }
});

test("legacy appointments without an absolute time still block overlapping wall-clock times", async () => {
  const slotDate = futureSlotDate();
  const restore = stubBooking({
    existingAppointments: [{ slotTime: "10:00 AM" }],
  });
  try {
    const result = await createAppointment({
      userId: "patient-2",
      userData: { name: "Patient Two" },
      docId: "doc-1",
      slotDate,
      slotTime: "10:20",
      timeZone: "Asia/Karachi",
    });
    assert.equal(result.success, false);
    assert.match(result.message, /overlaps/);
  } finally {
    restore();
  }
});
