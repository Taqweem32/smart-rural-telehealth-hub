import assert from "node:assert/strict";
import test from "node:test";
import jwt from "jsonwebtoken";
import appointmentModel from "../model/appointmentModel.js";
import clinicalRecordModel from "../model/clinicalRecordModel.js";
import medicineModel from "../model/medicineModel.js";
import pharmacyOrderModel from "../model/pharmacyOrderModel.js";
import pharmacyStaffModel from "../model/pharmacyStaffModel.js";
import serviceProviderModel from "../model/serviceProviderModel.js";
import userModel from "../model/userModel.js";
import {
  cancelMyPharmacyOrder,
  placePharmacyOrder,
  searchMedicines,
} from "../controllers/patientPharmacyController.js";
import {
  adjustMedicineStock,
  updatePharmacyOrderStatus,
  verifyPharmacyPrescription,
} from "../controllers/pharmacyController.js";
import { createPharmacyStaff } from "../controllers/pharmacyAdminController.js";
import authPharmacyStaff, { requirePharmacyRole } from "../middleware/authPharmacyStaff.js";
import {
  pharmacyOrderForPatient,
  pharmacyOrderForStaff,
  reserveStock,
  summarizePharmacyOrders,
} from "../utils/pharmacyOrders.js";
import {
  medicineBody,
  medicineStockBody,
  pharmacyOrderBody,
  pharmacyVerifyBody,
} from "../validation/schemas.js";
import { up, down } from "../migrations/20261130000000-pharmacy.js";

const ids = {
  pharmacy: "65f3000000000000000000a1",
  otherPharmacy: "65f3000000000000000000a2",
  rx: "65f3000000000000000000b1",
  otc: "65f3000000000000000000b2",
  user: "65f3000000000000000000c1",
  otherUser: "65f3000000000000000000c2",
  appointment: "65f3000000000000000000d1",
  doctor: "65f3000000000000000000e1",
  order: "65f3000000000000000000f1",
  staff: "65f3000000000000000000f9",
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
  try {
    await run();
  } finally {
    for (const [target, key, value] of originals) target[key] = value;
  }
};

const chain = (value) => ({
  select: () => chain(value),
  sort: () => chain(value),
  skip: () => chain(value),
  limit: () => chain(value),
  lean: async () => value,
  then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
});

const pharmacy = { _id: ids.pharmacy, name: "Sample Pharmacy", pharmacySettings: { delivery: false, deliveryFeeRs: 150 } };
const catalog = [
  { _id: ids.rx, name: "Amoxicillin", genericName: "amoxicillin", strength: "500 mg", form: "capsule", priceRs: 30, prescriptionRequired: true },
  { _id: ids.otc, name: "Paracetamol", genericName: "paracetamol", strength: "500 mg", form: "tablet", priceRs: 5, prescriptionRequired: false },
];
const staff = (pharmacyRole = "assistant") => ({ _id: ids.staff, name: "Sample Pharmacist", pharmacyRole, providerId: ids.pharmacy });

// Stock kept in memory so reservations and refunds can be checked.
const stockStub = (stock) => [
  medicineModel,
  "updateOne",
  async (query, change) => {
    const id = String(query._id);
    const delta = change.$inc.stockQty;
    if (query.stockQty?.$gte !== undefined && (stock[id] ?? 0) < query.stockQty.$gte) return { modifiedCount: 0 };
    stock[id] = (stock[id] ?? 0) + delta;
    return { modifiedCount: 1 };
  },
];

const orderStubs = (stock, overrides = []) => [
  [userModel, "findById", () => chain({ name: "Sample Patient", phone: "03001234567" })],
  [serviceProviderModel, "findOne", (query) =>
    chain(query._id === ids.pharmacy && query.type === "pharmacy" ? pharmacy : null)],
  [medicineModel, "find", (query) =>
    chain(query.providerId === ids.pharmacy ? catalog.filter((item) => query._id.$in.includes(item._id)) : [])],
  stockStub(stock),
  ...overrides,
];

const request = (body, userId = ids.user) => ({ userId, body: pharmacyOrderBody.parse(body), headers: {} });

// ---- Validation -----------------------------------------------------------------

test("order, medicine, stock and verification requests are validated", () => {
  const base = { providerId: ids.pharmacy, items: [{ medicineId: ids.otc, quantity: 2 }], fulfilmentMethod: "pickup" };
  assert.equal(pharmacyOrderBody.safeParse(base).success, true);
  assert.equal(pharmacyOrderBody.safeParse({ ...base, items: [] }).success, false);
  assert.equal(pharmacyOrderBody.safeParse({ ...base, items: [{ medicineId: ids.otc, quantity: 0 }] }).success, false);
  assert.equal(pharmacyOrderBody.safeParse({ ...base, items: [{ medicineId: ids.otc, quantity: 101 }] }).success, false);
  assert.equal(
    pharmacyOrderBody.safeParse({ ...base, items: [{ medicineId: ids.otc, quantity: 1 }, { medicineId: ids.otc, quantity: 2 }] }).success,
    false
  );
  const delivery = pharmacyOrderBody.safeParse({ ...base, fulfilmentMethod: "delivery" });
  assert.equal(delivery.error.issues[0].message, "Enter the address and phone number for delivery");

  // A new medicine needs a prescription unless the pharmacy says otherwise.
  assert.equal(medicineBody.parse({ name: "X", priceRs: 10 }).prescriptionRequired, true);
  assert.equal(medicineStockBody.safeParse({ medicineId: ids.otc, change: 0 }).success, false);
  assert.equal(medicineStockBody.safeParse({ medicineId: ids.otc, change: -5 }).success, true);
  const reject = pharmacyVerifyBody.safeParse({ orderId: ids.order, decision: "reject" });
  assert.equal(reject.error.issues[0].message, "Enter the reason the prescription was not accepted");
});

// ---- Placing orders --------------------------------------------------------------

test("over-the-counter orders are confirmed; prices and stock are taken at ordering", async () => {
  const stock = { [ids.otc]: 10, [ids.rx]: 10 };
  let created;
  await withStubs(
    orderStubs(stock, [
      [pharmacyOrderModel, "create", async (data) => {
        created = data;
        return { _id: ids.order, createdAt: new Date(), ...data };
      }],
    ]),
    async () => {
      const base = { providerId: ids.pharmacy, items: [{ medicineId: ids.otc, quantity: 4 }], fulfilmentMethod: "pickup" };

      const wrong = createResponse();
      await placePharmacyOrder(request({ ...base, providerId: ids.otherPharmacy }), wrong);
      assert.equal(wrong.statusCode, 404);

      const unknown = createResponse();
      await placePharmacyOrder(request({ ...base, items: [{ medicineId: ids.order, quantity: 1 }] }), unknown);
      assert.equal(unknown.body.message, "Choose medicines from this pharmacy");

      const noDelivery = createResponse();
      await placePharmacyOrder(
        request({ ...base, fulfilmentMethod: "delivery", address: { line1: "House 1", city: "Lahore", phone: "0300" } }),
        noDelivery
      );
      assert.equal(noDelivery.body.message, "This pharmacy does not deliver");

      const ok = createResponse();
      await placePharmacyOrder(request(base), ok);
      assert.equal(ok.statusCode, 201);
      assert.equal(created.status, "confirmed");
      assert.equal(created.verification.status, "not-needed");
      assert.equal(created.itemsTotalRs, 20);
      assert.equal(created.totalRs, 20);
      assert.equal(created.items[0].lineTotalRs, 20);
      assert.equal(stock[ids.otc], 6);
    }
  );
});

test("prescription-only medicines need the patient's own prescription and a pharmacist check", async () => {
  const stock = { [ids.otc]: 10, [ids.rx]: 10 };
  let created;
  let appointment = { _id: ids.appointment, docId: ids.doctor, docData: { name: "Dr. Sample" }, patientProfile: { kind: "self" } };
  await withStubs(
    orderStubs(stock, [
      [appointmentModel, "findOne", (query) => chain(query.userId === ids.user ? appointment : null)],
      [clinicalRecordModel, "findOne", () =>
        chain({ createdAt: new Date(), medications: [{ name: "Amoxicillin", strength: "500 mg", dosage: "1 capsule", frequency: "3 times a day", duration: "5 days" }] })],
      [pharmacyOrderModel, "create", async (data) => {
        created = data;
        return { _id: ids.order, createdAt: new Date(), ...data };
      }],
    ]),
    async () => {
      const base = { providerId: ids.pharmacy, items: [{ medicineId: ids.rx, quantity: 15 }], fulfilmentMethod: "pickup" };

      const none = createResponse();
      await placePharmacyOrder(request(base), none);
      assert.equal(none.statusCode, 400);
      assert.equal(none.body.message, "Prescription medicines need a prescription from one of your doctor visits");
      assert.equal(stock[ids.rx], 10);

      const withRx = { ...base, prescriptionAppointmentId: ids.appointment };
      const stranger = createResponse();
      await placePharmacyOrder(request(withRx, ids.otherUser), stranger);
      assert.equal(stranger.body.message, "Prescription not found");

      appointment = { ...appointment, patientProfile: { kind: "dependent", dependentId: "dep-1", name: "Child" } };
      const otherPerson = createResponse();
      await placePharmacyOrder(request(withRx), otherPerson);
      assert.equal(otherPerson.body.message, "This prescription is for a different person");
      appointment = { ...appointment, patientProfile: { kind: "self" } };

      const short = createResponse();
      await placePharmacyOrder(request(withRx), short);
      assert.equal(short.statusCode, 409);
      assert.equal(created, undefined);
      assert.equal(stock[ids.rx], 10);

      const ok = createResponse();
      await placePharmacyOrder(request({ ...withRx, items: [{ medicineId: ids.rx, quantity: 6 }] }), ok);
      assert.equal(ok.statusCode, 201);
      assert.equal(created.status, "pending-verification");
      assert.equal(created.verification.status, "pending");
      assert.equal(created.prescription.doctorId, ids.doctor);
      assert.equal(created.prescription.medicines[0].dosage, "1 capsule");
      assert.equal(stock[ids.rx], 4);
    }
  );
});

test("a short medicine puts back the stock already taken for the order", async () => {
  const stock = { [ids.otc]: 10, [ids.rx]: 1 };
  await withStubs([stockStub(stock)], async () => {
    const ok = await reserveStock(ids.pharmacy, [
      { medicineId: ids.otc, quantity: 3 },
      { medicineId: ids.rx, quantity: 2 },
    ]);
    assert.equal(ok, false);
    assert.deepEqual(stock, { [ids.otc]: 10, [ids.rx]: 1 });
  });
});

test("search escapes the patient's text and hides exact stock", async () => {
  let pattern;
  await withStubs(
    [
      [medicineModel, "find", (query) => {
        pattern = query.$or[0].name;
        return chain([{ ...catalog[1], providerId: ids.pharmacy, stockQty: 250 }]);
      }],
      [serviceProviderModel, "find", () => chain([{ _id: ids.pharmacy, name: "Sample Pharmacy", address: { city: "Lahore" } }])],
    ],
    async () => {
      const response = createResponse();
      await searchMedicines({ validQuery: { q: "para.*" } }, response);
      assert.equal(pattern.source, "para\\.\\*");
      const [result] = response.body.results;
      assert.equal(result.inStock, true);
      assert.equal(result.maxQuantity, 100);
      assert.equal(result.stockQty, undefined);
    }
  );
});

// ---- Pharmacy workflow --------------------------------------------------------------

test("only pharmacists verify; a rejection returns the stock exactly once", async () => {
  const guard = requirePharmacyRole("pharmacist");
  const blocked = createResponse();
  let passed = false;
  guard({ pharmacyStaff: staff("assistant") }, blocked, () => (passed = true));
  assert.equal(passed, false);
  assert.equal(blocked.statusCode, 403);

  const stock = { [ids.rx]: 4 };
  let verifyFilter;
  let released = false;
  const rejected = { _id: ids.order, providerId: ids.pharmacy, status: "rejected", items: [{ medicineId: ids.rx, quantity: 6 }], createdAt: new Date() };
  await withStubs(
    [
      stockStub(stock),
      [pharmacyOrderModel, "findOneAndUpdate", async (query) => {
        if (query.stockReleased === false) {
          if (released) return null;
          released = true;
          return rejected;
        }
        verifyFilter = query;
        return rejected;
      }],
    ],
    async () => {
      const req = { body: { orderId: ids.order, decision: "reject", note: "Different strength" }, pharmacy: { _id: ids.pharmacy }, pharmacyStaff: staff("pharmacist"), headers: {} };
      const first = createResponse();
      await verifyPharmacyPrescription(req, first);
      assert.equal(first.body.success, true);
      assert.equal(verifyFilter.status, "pending-verification");
      assert.equal(verifyFilter.providerId, ids.pharmacy);
      assert.equal(stock[ids.rx], 10);
      // A repeated call cannot add the stock back a second time.
      await verifyPharmacyPrescription(req, createResponse());
      assert.equal(stock[ids.rx], 10);
    }
  );
});

test("status changes follow the order's path and fulfilment method", async () => {
  let filter;
  await withStubs(
    [[pharmacyOrderModel, "findOneAndUpdate", async (query) => {
      filter = query;
      return null;
    }]],
    async () => {
      const req = (status) => ({ body: { orderId: ids.order, status, reason: "" }, pharmacy: { _id: ids.pharmacy }, pharmacyStaff: staff(), headers: {} });
      const response = createResponse();
      await updatePharmacyOrderStatus(req("ready-for-pickup"), response);
      assert.equal(response.statusCode, 409);
      assert.deepEqual(filter.status, { $in: ["preparing"] });
      assert.equal(filter["fulfilment.method"], "pickup");

      await updatePharmacyOrderStatus(req("preparing"), createResponse());
      // A prescription order cannot be prepared before a pharmacist approves it.
      assert.deepEqual(filter.status, { $in: ["confirmed"] });

      await updatePharmacyOrderStatus(req("completed"), createResponse());
      assert.deepEqual(filter.status, { $in: ["ready-for-pickup", "out-for-delivery"] });
    }
  );
});

test("patients cancel only before preparing starts, and get the stock back", async () => {
  const stock = { [ids.otc]: 6 };
  let filter;
  let claimed = false;
  await withStubs(
    [
      stockStub(stock),
      [pharmacyOrderModel, "findOneAndUpdate", async (query) => {
        if (query.stockReleased === false) {
          if (claimed) return null;
          claimed = true;
          return { _id: ids.order };
        }
        filter = query;
        return { _id: ids.order, providerId: ids.pharmacy, status: "cancelled", items: [{ medicineId: ids.otc, quantity: 4 }], createdAt: new Date() };
      }],
    ],
    async () => {
      const response = createResponse();
      await cancelMyPharmacyOrder({ userId: ids.user, body: { orderId: ids.order }, headers: {} }, response);
      assert.equal(response.body.success, true);
      assert.deepEqual(filter.status, { $in: ["pending-verification", "confirmed"] });
      assert.equal(filter.userId, ids.user);
      assert.equal(stock[ids.otc], 10);
    }
  );
});

test("stock adjustments never go below zero", async () => {
  let filter;
  await withStubs(
    [
      [medicineModel, "findOneAndUpdate", async (query) => {
        filter = query;
        return null;
      }],
      [medicineModel, "exists", async () => true],
    ],
    async () => {
      const response = createResponse();
      await adjustMedicineStock(
        { body: { medicineId: ids.otc, change: -5 }, pharmacy: { _id: ids.pharmacy }, pharmacyStaff: staff("manager"), headers: {} },
        response
      );
      assert.equal(response.statusCode, 409);
      assert.equal(response.body.message, "Stock cannot go below zero");
      assert.deepEqual(filter.stockQty, { $gte: 5 });
      assert.equal(filter.providerId, ids.pharmacy);
    }
  );
});

// ---- Views, accounts, dashboard, migration ----------------------------------------------

test("patients see tracking without staff names; staff see the prescription and reuse", () => {
  const order = {
    _id: ids.order,
    providerId: ids.pharmacy,
    status: "pending-verification",
    items: [{ medicineId: ids.rx, name: "Amoxicillin", quantity: 6, priceRs: 30, lineTotalRs: 180, prescriptionRequired: true }],
    itemsTotalRs: 180,
    totalRs: 180,
    prescription: { appointmentId: ids.appointment, doctorName: "Dr. Sample", medicines: [{ name: "Amoxicillin", dosage: "1 capsule" }] },
    verification: { status: "pending" },
    fulfilment: { method: "pickup" },
    statusHistory: [{ status: "pending-verification", at: new Date(), by: { role: "pharmacy-staff", name: "Staff Name" } }],
    createdAt: new Date(),
  };
  const patientView = pharmacyOrderForPatient(order);
  assert.equal(JSON.stringify(patientView).includes("Staff Name"), false);
  assert.equal(patientView.prescription.medicines, undefined);
  assert.equal(patientView.tracking.length, 1);
  const staffView = pharmacyOrderForStaff(order, 2);
  assert.equal(staffView.prescription.medicines[0].dosage, "1 capsule");
  assert.equal(staffView.prescription.otherOrders, 2);
});

test("pharmacy staff tokens: other roles are refused; admins attach staff to pharmacies only", async () => {
  const previous = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-secret";
  try {
    const response = createResponse();
    let passed = false;
    await authPharmacyStaff(
      { headers: { phtoken: jwt.sign({ id: ids.staff, role: "lab-staff" }, "test-secret") } },
      response,
      () => (passed = true)
    );
    assert.equal(passed, false);
    assert.equal(response.statusCode, 401);
  } finally {
    if (previous === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous;
  }

  let created = false;
  await withStubs(
    [
      [serviceProviderModel, "exists", async (query) => query.type === "pharmacy" && query._id === ids.pharmacy],
      [pharmacyStaffModel, "create", async () => {
        created = true;
        return {};
      }],
    ],
    async () => {
      const response = createResponse();
      await createPharmacyStaff(
        { body: { providerId: ids.otherPharmacy, name: "X", email: "x@example.com", password: "long-enough-1", pharmacyRole: "pharmacist" }, admin: { id: "a1" }, headers: {} },
        response
      );
      assert.equal(response.statusCode, 400);
      assert.equal(response.body.message, "Choose an active pharmacy");
      assert.equal(created, false);
    }
  );
});

test("pharmacy dashboard counts orders, cash and timings without patient details", () => {
  const at = (hours) => new Date(Date.UTC(2026, 10, 20, 4 + hours));
  const summary = summarizePharmacyOrders([
    {
      status: "completed",
      createdAt: at(0),
      totalRs: 180,
      payment: { status: "paid" },
      fulfilment: { method: "delivery" },
      prescription: { appointmentId: ids.appointment },
      verification: { status: "approved", at: at(1) },
      items: [{ name: "Amoxicillin", strength: "500 mg", quantity: 6 }],
      statusHistory: [{ status: "completed", at: at(5) }],
    },
    { status: "rejected", createdAt: at(1), totalRs: 30, items: [{ name: "Amoxicillin", strength: "500 mg", quantity: 1 }], statusHistory: [] },
    { status: "confirmed", createdAt: at(2), totalRs: 10, items: [{ name: "Paracetamol", strength: "500 mg", quantity: 2 }], statusHistory: [] },
  ]);
  assert.equal(summary.totals.orders, 3);
  assert.equal(summary.totals.completed, 1);
  assert.equal(summary.totals.rejected, 1);
  assert.equal(summary.totals.delivery, 1);
  assert.equal(summary.totals.paidRs, 180);
  assert.equal(summary.medians.orderToCompletedHours, 5);
  assert.equal(summary.medians.orderToVerifiedHours, 1);
  assert.deepEqual(summary.topMedicines[0], { name: "Amoxicillin 500 mg", quantity: 6, orders: 1 });
});

test("pharmacy migration adds and removes only its indexes", async () => {
  const created = [];
  const dropped = [];
  const db = {
    collection: (name) => ({
      createIndex: async (keys, options) => created.push([name, options.name, Boolean(options.unique)]),
      dropIndex: async (indexName) => dropped.push([name, indexName]),
    }),
  };
  await up(db);
  await down(db);
  assert.equal(created.length, 7);
  assert.deepEqual(
    created.filter(([, , unique]) => unique).map(([name, index]) => `${name}.${index}`),
    ["pharmacystaffs.email_1", "pharmacymedicines.providerId_1_nameKey_1"]
  );
  assert.deepEqual(dropped, created.map(([name, index]) => [name, index]));
});
