import test from "node:test";
import assert from "node:assert/strict";
import {
  getAppointmentDateTime,
  getReservedEpochMinutes,
  getReservedMinutes,
  parseSlotDate,
  parseSlotTime,
  releaseAppointmentSlot,
  slotsOverlap,
} from "../utils/appointmentSlots.js";

test("parses valid calendar dates and rejects invalid dates", () => {
  assert.equal(parseSlotDate("29_2_2028")?.getDate(), 29);
  assert.equal(parseSlotDate("29_2_2027"), null);
  assert.equal(parseSlotDate("1/1/2027"), null);
});

test("accepts arbitrary minute-level 24-hour and legacy 12-hour times", () => {
  assert.equal(parseSlotTime("00:05"), 5);
  assert.equal(parseSlotTime("23:30"), 1410);
  assert.equal(parseSlotTime("11:15 PM"), 1395);
  assert.equal(parseSlotTime("24:00"), null);
  assert.equal(parseSlotTime("08:60"), null);
});

test("resolves appointment wall time in the supplied timezone", () => {
  assert.equal(
    getAppointmentDateTime("22_10_2026", "10:30", "Asia/Karachi").toISOString(),
    "2026-10-22T05:30:00.000Z"
  );
  assert.equal(
    getAppointmentDateTime("22_10_2026", "10:30", "UTC").toISOString(),
    "2026-10-22T10:30:00.000Z"
  );
  assert.equal(
    getAppointmentDateTime("29_3_2026", "02:30", "Europe/Paris"),
    null
  );
  assert.equal(getAppointmentDateTime("22_10_2026", "10:30", "Invalid/Zone"), null);
});

test("reserves 30 minutes and rejects only overlapping intervals", () => {
  assert.equal(slotsOverlap(600, 629), true);
  assert.equal(slotsOverlap(600, 630), false);
  assert.equal(getReservedMinutes(1410).length, 30);
  assert.equal(getReservedMinutes(1410).at(-1), 1439);
  assert.equal(
    getReservedEpochMinutes(new Date("2026-10-22T05:30:00.000Z")).length,
    30
  );
});

test("cancellation releases local and absolute minute reservations", async () => {
  let update;
  await releaseAppointmentSlot(
    {
      updateOne: async (filter, updateDocument) => {
        assert.deepEqual(filter, { _id: "doctor-1" });
        update = updateDocument;
      },
    },
    {
      docId: "doctor-1",
      slotDate: "22_10_2026",
      slotTime: "10:30",
      scheduledAt: new Date("2026-10-22T05:30:00.000Z"),
    }
  );

  assert.equal(update.$pull["slots_booked.22_10_2026"], "10:30");
  assert.equal(
    update.$pull["slotReservations.22_10_2026"].$in.length,
    30
  );
  assert.equal(update.$pull.reservedMeetingMinutes.$in.length, 30);
});
