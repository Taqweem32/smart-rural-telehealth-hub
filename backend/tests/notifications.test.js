import assert from "node:assert/strict";
import test from "node:test";
import appointmentModel from "../model/appointmentModel.js";
import notificationModel from "../model/notificationModel.js";
import pharmacyOrderModel from "../model/pharmacyOrderModel.js";
import {
  cleanNotificationParams,
  notificationChannelStatus,
  notify,
} from "../utils/notifications.js";
import { reminderDedupeKey, sendDueReminders } from "../utils/appointmentReminders.js";
import {
  listDoctorNotifications,
  listMyNotifications,
  markMyNotificationsRead,
} from "../controllers/notificationController.js";
import { appointmentApprove } from "../controllers/doctorController.js";
import { verifyPharmacyPrescription } from "../controllers/pharmacyController.js";
import { notificationListQuery, notificationReadBody } from "../validation/schemas.js";
import { up, down } from "../migrations/20261201000000-notifications.js";

const ids = {
  user: "65f4000000000000000000a1",
  doctor: "65f4000000000000000000b1",
  appointment: "65f4000000000000000000c1",
  note: "65f4000000000000000000d1",
  order: "65f4000000000000000000e1",
  pharmacy: "65f4000000000000000000f1",
};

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

const withStubs = async (stubs, run) => {
  const originals = stubs.map(([target, key]) => [target, key, target[key]]);
  for (const [target, key, value] of stubs) target[key] = value;
  notify.allowWithoutConnection = true;
  try {
    await run();
  } finally {
    notify.allowWithoutConnection = false;
    for (const [target, key, value] of originals) target[key] = value;
  }
};

const chain = (value, seen = {}) => ({
  select: () => chain(value, seen),
  sort: (arg) => {
    seen.sort = arg;
    return chain(value, seen);
  },
  limit: (arg) => {
    seen.limit = arg;
    return chain(value, seen);
  },
  lean: async () => value,
  then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
});

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("notification parameters keep only short display values, never clinical content", () => {
  const params = cleanNotificationParams({
    appointmentId: ids.appointment,
    doctorName: "Dr. Test",
    scheduledAt: new Date("2026-12-01T10:00:00.000Z"),
    diagnosis: "should not be kept",
    medications: ["should not be kept"],
    notes: "should not be kept",
    patientName: "x".repeat(500),
    by: "",
  });
  assert.deepEqual(Object.keys(params).sort(), ["appointmentId", "doctorName", "patientName", "scheduledAt"]);
  assert.equal(params.scheduledAt, "2026-12-01T10:00:00.000Z");
  assert.equal(params.patientName.length, 120);
});

test("no SMS or email provider is integrated: only in-app is reported as on", () => {
  assert.deepEqual(notificationChannelStatus(), { inApp: true, sms: false, email: false });
});

test("notify stores one notification, ignores a repeated dedupe key and rejects unknown types", async () => {
  const created = [];
  await withStubs(
    [
      [
        notificationModel,
        "create",
        async (doc) => {
          if (created.some((item) => item.dedupeKey && item.dedupeKey === doc.dedupeKey)) {
            const error = new Error("duplicate");
            error.code = 11000;
            throw error;
          }
          created.push(doc);
          return { _id: ids.note, ...doc };
        },
      ],
    ],
    async () => {
      const first = await notify({
        recipientRole: "user",
        recipientId: ids.user,
        type: "appointment-reminder",
        params: { appointmentId: ids.appointment },
        link: "/my-appointments",
        dedupeKey: "k1",
      });
      const repeat = await notify({
        recipientRole: "user",
        recipientId: ids.user,
        type: "appointment-reminder",
        dedupeKey: "k1",
      });
      const unknown = await notify({ recipientRole: "user", recipientId: ids.user, type: "made-up" });
      const noRecipient = await notify({ recipientRole: "admin", recipientId: ids.user, type: "appointment-reminder" });
      assert.ok(first);
      assert.equal(repeat, null);
      assert.equal(unknown, null);
      assert.equal(noRecipient, null);
      assert.equal(created.length, 1);
      assert.equal(created[0].recipientId, ids.user);
    }
  );
});

test("a failed notification write never throws to the caller", async () => {
  await withStubs(
    [[notificationModel, "create", async () => { throw new Error("database down"); }]],
    async () => {
      const result = await notify({ recipientRole: "doctor", recipientId: ids.doctor, type: "appointment-requested" });
      assert.equal(result, null);
    }
  );
});

test("patients list only their own notifications, newest first, with unread count", async () => {
  let listFilter;
  let countFilter;
  const seen = {};
  const items = [
    { _id: "n3", type: "appointment-approved", params: { doctorName: "Dr. A" }, link: "/my-appointments", createdAt: new Date() },
    { _id: "n2", type: "lab-report-ready", params: {}, readAt: new Date(), createdAt: new Date() },
    { _id: "n1", type: "visit-record-ready", params: {}, createdAt: new Date() },
  ];
  await withStubs(
    [
      [notificationModel, "find", (filter) => { listFilter = filter; return chain(items, seen); }],
      [notificationModel, "countDocuments", async (filter) => { countFilter = filter; return 2; }],
    ],
    async () => {
      const res = createResponse();
      await listMyNotifications(
        { userId: ids.user, body: { userId: "someone-else" }, validQuery: { limit: 2 } },
        res
      );
      assert.equal(res.body.success, true);
      assert.equal(listFilter.recipientRole, "user");
      assert.equal(listFilter.recipientId, ids.user);
      assert.deepEqual(seen.sort, { createdAt: -1 });
      assert.equal(seen.limit, 3);
      assert.equal(res.body.notifications.length, 2);
      assert.equal(res.body.hasMore, true);
      assert.equal(res.body.notifications[1].read, true);
      assert.equal(res.body.unread, 2);
      assert.deepEqual(countFilter, { recipientRole: "user", recipientId: ids.user, readAt: { $exists: false } });
      assert.equal(res.body.channels.sms, false);
    }
  );
});

test("doctors read the doctor inbox by their authenticated id", async () => {
  let listFilter;
  await withStubs(
    [
      [notificationModel, "find", (filter) => { listFilter = filter; return chain([]); }],
      [notificationModel, "countDocuments", async () => 0],
    ],
    async () => {
      const res = createResponse();
      await listDoctorNotifications(
        { doctorId: ids.doctor, validQuery: { limit: 20, before: "2026-12-01T00:00:00.000Z" } },
        res
      );
      assert.equal(listFilter.recipientRole, "doctor");
      assert.equal(listFilter.recipientId, ids.doctor);
      assert.ok(listFilter.createdAt.$lt instanceof Date);
    }
  );
});

test("marking read only touches the signed-in recipient's unread notifications", async () => {
  let updateFilter;
  await withStubs(
    [
      [notificationModel, "updateMany", async (filter) => { updateFilter = filter; return {}; }],
      [notificationModel, "countDocuments", async () => 0],
    ],
    async () => {
      const res = createResponse();
      await markMyNotificationsRead({ userId: ids.user, body: { ids: [ids.note] } }, res);
      assert.equal(res.body.success, true);
      assert.equal(res.body.messageCode, undefined);
      assert.equal(updateFilter.recipientId, ids.user);
      assert.equal(updateFilter.recipientRole, "user");
      assert.deepEqual(updateFilter._id, { $in: [ids.note] });
      assert.deepEqual(updateFilter.readAt, { $exists: false });

      const all = createResponse();
      await markMyNotificationsRead({ userId: ids.user, body: { all: true } }, all);
      assert.equal(updateFilter._id, undefined);
    }
  );
});

test("notification request schemas", () => {
  assert.equal(notificationReadBody.safeParse({}).success, false);
  assert.equal(notificationReadBody.safeParse({ ids: [] }).success, false);
  assert.equal(notificationReadBody.safeParse({ ids: ["not-an-id"] }).success, false);
  assert.equal(notificationReadBody.safeParse({ ids: [ids.note] }).success, true);
  assert.equal(notificationReadBody.safeParse({ all: true }).success, true);
  assert.equal(notificationListQuery.parse({}).limit, 20);
  assert.equal(notificationListQuery.safeParse({ limit: "51" }).success, false);
  assert.equal(notificationListQuery.safeParse({ before: "yesterday" }).success, false);
});

test("reminders: approved visits in the next 24 hours, one per visit time", async () => {
  const now = new Date("2026-12-01T08:00:00.000Z");
  const visit = {
    _id: ids.appointment,
    userId: ids.user,
    docId: ids.doctor,
    docData: { name: "Dr. A" },
    userData: { name: "Patient" },
    scheduledAt: new Date("2026-12-01T12:00:00.000Z"),
    timeZone: "Asia/Karachi",
  };
  let findFilter;
  const created = [];
  await withStubs(
    [
      [appointmentModel, "find", (filter) => { findFilter = filter; return chain([visit]); }],
      [
        notificationModel,
        "create",
        async (doc) => {
          if (created.some((item) => item.dedupeKey === doc.dedupeKey)) {
            const error = new Error("duplicate");
            error.code = 11000;
            throw error;
          }
          created.push(doc);
          return doc;
        },
      ],
    ],
    async () => {
      const first = await sendDueReminders(now);
      const second = await sendDueReminders(now);
      assert.deepEqual(first, { checked: 1, sent: 1 });
      assert.deepEqual(second, { checked: 1, sent: 0 });
      assert.equal(findFilter.approvalStatus, "approved");
      assert.equal(findFilter.cancelled, false);
      assert.equal(findFilter.scheduledAt.$gt.getTime(), now.getTime());
      assert.equal(findFilter.scheduledAt.$lte.getTime(), now.getTime() + 24 * 3600 * 1000);
      assert.equal(created[0].type, "appointment-reminder");
      assert.equal(created[0].recipientId, ids.user);
      assert.equal(created[0].dedupeKey, reminderDedupeKey(visit));
      // A rescheduled visit gets a new key, so it is reminded again.
      assert.notEqual(
        reminderDedupeKey({ ...visit, scheduledAt: new Date("2026-12-01T15:00:00.000Z") }),
        reminderDedupeKey(visit)
      );
    }
  );
});

test("approving a visit notifies the patient", async () => {
  const created = [];
  await withStubs(
    [
      [
        appointmentModel,
        "findOneAndUpdate",
        async () => ({
          _id: ids.appointment,
          userId: ids.user,
          docId: ids.doctor,
          docData: { name: "Dr. A" },
          userData: { name: "Patient" },
          patientProfile: { kind: "dependent", name: "Child" },
          scheduledAt: new Date("2026-12-02T10:00:00.000Z"),
        }),
      ],
      [notificationModel, "create", async (doc) => { created.push(doc); return doc; }],
    ],
    async () => {
      const res = createResponse();
      await appointmentApprove({ body: { docId: ids.doctor, appointmentId: ids.appointment } }, res);
      await settle();
      assert.equal(res.body.success, true);
      assert.equal(created.length, 1);
      assert.equal(created[0].type, "appointment-approved");
      assert.equal(created[0].recipientRole, "user");
      assert.equal(created[0].recipientId, ids.user);
      assert.equal(created[0].params.patientName, "Child");
      assert.equal(created[0].params.doctorName, "Dr. A");
    }
  );
});

test("a rejected prescription notifies the patient without medicine names or the reason", async () => {
  const created = [];
  const order = {
    _id: ids.order,
    userId: ids.user,
    providerId: ids.pharmacy,
    providerName: "Sample Pharmacy",
    patient: { name: "Patient" },
    status: "rejected",
    items: [{ name: "Secret medicine", quantity: 1 }],
    verification: { status: "rejected", note: "Private reason" },
    statusHistory: [],
    toObject() {
      return this;
    },
  };
  await withStubs(
    [
      [pharmacyOrderModel, "findOneAndUpdate", async (filter) => (filter.stockReleased === false ? null : order)],
      [notificationModel, "create", async (doc) => { created.push(doc); return doc; }],
    ],
    async () => {
      const res = createResponse();
      await verifyPharmacyPrescription(
        {
          body: { orderId: ids.order, decision: "reject", note: "Private reason" },
          pharmacy: { _id: ids.pharmacy },
          pharmacyStaff: { _id: "s1", name: "Pharmacist", pharmacyRole: "pharmacist" },
          headers: {},
        },
        res
      );
      await settle();
      assert.equal(res.body.success, true);
      assert.equal(created.length, 1);
      assert.equal(created[0].type, "pharmacy-prescription-rejected");
      assert.equal(created[0].link, "/my-medicine-orders");
      const text = JSON.stringify(created[0]);
      assert.equal(text.includes("Secret medicine"), false);
      assert.equal(text.includes("Private reason"), false);
    }
  );
});

test("notifications migration creates and drops only its indexes", async () => {
  const created = [];
  const dropped = [];
  const db = {
    collection: (name) => ({
      createIndex: async (keys, options) => created.push([name, options.name]),
      dropIndex: async (indexName) => {
        if (indexName === "dedupeKey_1" && dropped.length > 10) {
          const error = new Error("missing");
          error.code = 27;
          throw error;
        }
        dropped.push([name, indexName]);
      },
    }),
  };
  await up(db);
  await down(db);
  assert.equal(created.length, 4);
  assert.deepEqual(created.map(([, name]) => name), dropped.map(([, name]) => name));
  assert.ok(created.some(([collection, name]) => collection === "appointments" && name === "approvalStatus_1_scheduledAt_1"));
});
