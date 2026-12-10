import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import authUser from "../middleware/authUser.js";
import authDoctor from "../middleware/authDoctor.js";
import { uploadImage } from "../middleware/multer.js";
import { updateProfile } from "../controllers/userController.js";
import userRouter from "../routes/userRoute.js";
import doctorModel from "../model/doctorModel.js";
import userModel from "../model/userModel.js";
import { authenticateMeetingParticipant } from "../utils/meetingAccess.js";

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

const withEnv = async (values, run) => {
  const previous = Object.fromEntries(
    Object.keys(values).map((key) => [key, process.env[key]])
  );
  Object.assign(process.env, values);
  try {
    return await run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

const runMiddleware = async (middleware, headers, body = {}) => {
  const req = { headers, body };
  const res = createResponse();
  let nextCalled = false;
  await middleware(req, res, () => {
    nextCalled = true;
  });
  return { req, res, nextCalled };
};

const adminEnv = {
  JWT_SECRET: "security-test-secret",
  ADMIN_EMAIL: "admin@example.com",
  ADMIN_PASSWORD: "admin-password-123",
};

// Admin sign-in, sessions and permissions are covered in sessionsAndRbac.test.js.

test("patient routes reject hub meeting, hub staff, doctor, and admin tokens", async () => {
  await withEnv(adminEnv, async () => {
    const secret = adminEnv.JWT_SECRET;
    const rejected = [
      jwt.sign(
        {
          id: "hub-patient-1",
          meetingScope: "hub-patient",
          appointmentId: "appointment-1",
          hubId: "hub-1",
        },
        secret
      ),
      jwt.sign({ id: "staff-1", role: "hub-staff" }, secret),
      jwt.sign({ id: "doctor-1", role: "doctor" }, secret),
      jwt.sign({ role: "admin", credential: "x" }, secret),
      jwt.sign(adminEnv.ADMIN_EMAIL + adminEnv.ADMIN_PASSWORD, secret),
    ];
    for (const token of rejected) {
      const result = await runMiddleware(authUser, { token });
      assert.equal(result.nextCalled, false, `accepted ${JSON.stringify(jwt.decode(token))}`);
      assert.equal(result.res.body.success, false);
    }

    for (const claims of [{ id: "user-1" }, { id: "user-1", role: "patient" }]) {
      const result = await runMiddleware(
        authUser,
        { token: jwt.sign(claims, secret) },
        { userId: "spoofed" }
      );
      assert.equal(result.nextCalled, true);
      assert.equal(result.req.userId, "user-1");
      assert.equal(result.req.body.userId, "user-1");
    }
  });
});

test("doctor routes reject tokens minted for other roles before any lookup", async () => {
  await withEnv(adminEnv, async () => {
    const originalFindById = doctorModel.findById;
    let lookups = 0;
    doctorModel.findById = () => {
      lookups += 1;
      return { select: async () => ({ approvalStatus: "approved" }) };
    };
    try {
      for (const claims of [
        { id: "doctor-1", role: "patient" },
        { id: "doctor-1", role: "hub-staff" },
        { id: "doctor-1", meetingScope: "hub-patient" },
      ]) {
        const result = await runMiddleware(authDoctor, {
          dtoken: jwt.sign(claims, adminEnv.JWT_SECRET),
        });
        assert.equal(result.nextCalled, false);
      }
      assert.equal(lookups, 0);

      for (const claims of [{ id: "doctor-1" }, { id: "doctor-1", role: "doctor" }]) {
        const result = await runMiddleware(authDoctor, {
          dtoken: jwt.sign(claims, adminEnv.JWT_SECRET),
        });
        assert.equal(result.nextCalled, true);
        assert.equal(result.req.body.docId, "doctor-1");
      }
    } finally {
      doctorModel.findById = originalFindById;
    }
  });
});

test("meeting participants cannot present a token under another role", async () => {
  await withEnv(adminEnv, async () => {
    const sign = (claims) => jwt.sign(claims, adminEnv.JWT_SECRET);
    assert.throws(() =>
      authenticateMeetingParticipant({ token: sign({ id: "d", role: "doctor" }) })
    );
    assert.throws(() =>
      authenticateMeetingParticipant({ dtoken: sign({ id: "p", role: "patient" }) })
    );
    assert.throws(() =>
      authenticateMeetingParticipant({ token: sign({ id: "s", role: "hub-staff" }) })
    );
    assert.equal(
      authenticateMeetingParticipant({ token: sign({ id: "p", role: "patient" }) }).role,
      "patient"
    );
    assert.equal(
      authenticateMeetingParticipant({ dtoken: sign({ id: "d", role: "doctor" }) }).role,
      "doctor"
    );
    assert.equal(
      authenticateMeetingParticipant({
        token: sign({
          id: "hub-patient-1",
          meetingScope: "hub-patient",
          appointmentId: "a",
          hubId: "h",
        }),
      }).meetingScope,
      "hub-patient"
    );
  });
});

test("profile update authenticates before parsing uploads and ignores a body userId", async () => {
  const route = userRouter.stack.find(
    (layer) => layer.route?.path === "/update-profile"
  ).route;
  assert.equal(route.stack[0].handle, authUser);

  const originalUpdate = userModel.findByIdAndUpdate;
  const updatedIds = [];
  userModel.findByIdAndUpdate = async (id) => {
    updatedIds.push(id);
  };
  try {
    const response = createResponse();
    await updateProfile(
      {
        userId: "authenticated-user",
        body: {
          userId: "someone-else",
          name: "Patient",
          phone: "0300",
          dob: "2000-01-01",
          gender: "Male",
          address: JSON.stringify({ line1: "", line2: "" }),
        },
      },
      response
    );
    assert.equal(response.body.success, true);
    assert.deepEqual(updatedIds, ["authenticated-user"]);
  } finally {
    userModel.findByIdAndUpdate = originalUpdate;
  }
});

test("image uploads use random names, enforce type and size, and remove temp files", async (t) => {
  const seen = [];
  const app = express();
  app.post("/upload", uploadImage("image"), (req, res) => {
    seen.push(req.file);
    res.json({
      success: true,
      filename: req.file?.filename,
      existedDuringRequest: Boolean(req.file && existsSync(req.file.path)),
    });
  });
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/upload`;

  const send = async (bytes, type, name) => {
    const form = new FormData();
    form.append("image", new Blob([bytes], { type }), name);
    const response = await fetch(url, { method: "POST", body: form });
    return response.json();
  };

  const accepted = await send(new Uint8Array([137, 80, 78, 71]), "image/png", "photo.png");
  assert.equal(accepted.success, true);
  assert.equal(accepted.existedDuringRequest, true);
  assert.match(accepted.filename, /^upload-[0-9a-f-]{36}\.png$/);
  assert.notEqual(accepted.filename, "photo.png");
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(existsSync(seen[0].path), false);

  const second = await send(new Uint8Array([1]), "image/png", "photo.png");
  assert.notEqual(second.filename, accepted.filename);

  const gif = await send(new Uint8Array([71, 73, 70]), "image/gif", "anim.gif");
  assert.equal(gif.success, false);
  assert.match(gif.message, /Only JPG, PNG, or WebP/);

  const large = await send(new Uint8Array(5 * 1024 * 1024 + 1), "image/jpeg", "big.jpg");
  assert.equal(large.success, false);
  assert.match(large.message, /5 MB or smaller/);
  assert.equal(seen.length, 2);
});
