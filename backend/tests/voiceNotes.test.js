import assert from "node:assert/strict";
import test from "node:test";
import appointmentMessageModel from "../model/appointmentMessageModel.js";
import appointmentModel from "../model/appointmentModel.js";
import auditLogModel from "../model/auditLogModel.js";
import doctorModel from "../model/doctorModel.js";
import voiceNoteModel from "../model/voiceNoteModel.js";
import { getVoiceNote, serializeMessage, uploadVoiceNote } from "../controllers/meetingController.js";
import { recordAudit } from "../utils/audit.js";
import {
  baseMimeType,
  detectAudioType,
  maxVoiceNotesPerSender,
  voiceNoteDuration,
} from "../utils/voiceNotes.js";

const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(40, 1)]);
const ogg = Buffer.concat([Buffer.from("OggS"), Buffer.alloc(40, 1)]);
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from("ftypM4A "), Buffer.alloc(40, 1)]);
const noteId = "64b7f0c2a1b2c3d4e5f60718";

const appointmentId = "64b7f0c2a1b2c3d4e5f60001";
const liveAppointment = () => ({
  _id: appointmentId,
  userId: "patient-1",
  docId: "doctor-1",
  consultationType: "video",
  approvalStatus: "approved",
  payment: true,
  cancelled: false,
  isCompleted: false,
  scheduledAt: new Date(),
  userData: { name: "Patient One" },
  docData: { name: "Dr. Two" },
});

const response = () => ({
  statusCode: 200,
  headers: {},
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
  set(values) {
    Object.assign(this.headers, values);
    return this;
  },
  send(body) {
    this.sent = body;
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

test("voice note helpers recognise real audio and sensible lengths", () => {
  assert.equal(detectAudioType(webm), "audio/webm");
  assert.equal(detectAudioType(ogg), "audio/ogg");
  assert.equal(detectAudioType(mp4), "audio/mp4");
  assert.equal(detectAudioType(Buffer.from("%PDF-1.7 not audio at all")), null);
  assert.equal(detectAudioType(Buffer.from([0x1a, 0x45])), null);
  assert.equal(detectAudioType("text"), null);

  assert.equal(voiceNoteDuration("12.4"), 12);
  assert.equal(voiceNoteDuration(120), 120);
  assert.equal(voiceNoteDuration(0), null);
  assert.equal(voiceNoteDuration(121), null);
  assert.equal(voiceNoteDuration("abc"), null);
  assert.equal(voiceNoteDuration(undefined), null);

  assert.equal(baseMimeType("audio/webm;codecs=opus"), "audio/webm");
  assert.equal(baseMimeType(42), "");
});

test("serializeMessage exposes a voice note id but never stored bytes or URLs", () => {
  const view = serializeMessage({
    _id: "m1",
    appointmentId,
    senderId: "patient-1",
    senderRole: "patient",
    senderName: "Patient One",
    text: "",
    voice: { noteId, durationSeconds: 7, contentType: "audio/webm" },
    createdAt: new Date(),
  });
  assert.deepEqual(view.voice, { id: noteId, durationSeconds: 7, contentType: "audio/webm" });
  assert.equal(view.attachment, undefined);

  const textOnly = serializeMessage({ _id: "m2", appointmentId, text: "Hello" });
  assert.equal(textOnly.voice, undefined);
});

test("a participant sends a voice message during the visit window", async () => {
  const created = { notes: [], messages: [], audits: [], emitted: [] };
  recordAudit.allowWithoutConnection = true;
  await withStubs(
    [
      [appointmentModel, "findById", async (id) => (id === appointmentId ? liveAppointment() : null)],
      [doctorModel, "findById", () => ({ select: async () => ({ approvalStatus: "approved" }) })],
      [voiceNoteModel, "countDocuments", async () => 0],
      [voiceNoteModel, "create", async (doc) => {
        created.notes.push(doc);
        return { _id: noteId, ...doc };
      }],
      [appointmentMessageModel, "create", async (doc) => {
        created.messages.push(doc);
        return { _id: "message-1", createdAt: new Date(), ...doc };
      }],
      [auditLogModel, "create", async (doc) => {
        created.audits.push(doc);
        return doc;
      }],
    ],
    async () => {
      const io = { to: (room) => ({ emit: (event, body) => created.emitted.push({ room, event, body }) }) };
      const res = response();
      await uploadVoiceNote(
        {
          params: { appointmentId },
          meetingParticipant: { id: "patient-1", role: "patient" },
          file: { buffer: webm, mimetype: "audio/webm;codecs=opus" },
          body: { duration: "6.6" },
          headers: {},
          app: { get: () => io },
        },
        res
      );
      await new Promise((resolve) => setImmediate(resolve));

      assert.equal(res.statusCode, 201);
      assert.deepEqual(res.body.message.voice, { id: noteId, durationSeconds: 7, contentType: "audio/webm" });
      assert.equal(created.notes[0].contentType, "audio/webm");
      assert.equal(created.notes[0].senderRole, "patient");
      assert.equal(created.messages[0].senderName, "Patient One");
      assert.equal(created.messages[0].text, "");
      assert.equal(created.emitted[0].room, `appointment:${appointmentId}`);
      assert.equal(created.emitted[0].event, "meeting:message");
      assert.equal(created.audits[0].action, "meeting.voice-note");
      assert.deepEqual(created.audits[0].details, { durationSeconds: 7 });
    }
  );
  recordAudit.allowWithoutConnection = false;
});

test("voice uploads are refused when unreadable, too long, over the limit or not yours", async () => {
  let count = 0;
  let creates = 0;
  await withStubs(
    [
      [appointmentModel, "findById", async (id) => (id === appointmentId ? liveAppointment() : null)],
      [voiceNoteModel, "countDocuments", async () => count],
      [voiceNoteModel, "create", async () => {
        creates += 1;
        return { _id: noteId };
      }],
      [appointmentMessageModel, "create", async () => ({ _id: "m" })],
    ],
    async () => {
      const send = async (overrides) => {
        const res = response();
        await uploadVoiceNote(
          {
            params: { appointmentId },
            meetingParticipant: { id: "patient-1", role: "patient" },
            file: { buffer: webm },
            body: { duration: 5 },
            headers: {},
            app: { get: () => null },
            ...overrides,
          },
          res
        );
        return res;
      };

      const missing = await send({ file: undefined });
      assert.equal(missing.statusCode, 400);
      assert.equal(missing.body.message, "Record a voice message to send");

      const disguised = await send({ file: { buffer: Buffer.from("%PDF-1.7 pretending to be audio") } });
      assert.equal(disguised.statusCode, 400);
      assert.match(disguised.body.message, /could not be read/);

      const tooLong = await send({ body: { duration: 600 } });
      assert.equal(tooLong.statusCode, 400);
      assert.match(tooLong.body.message, /between 1 second and 2 minutes/);

      count = maxVoiceNotesPerSender;
      const overLimit = await send({});
      assert.equal(overLimit.statusCode, 429);
      count = 0;

      const stranger = await send({ meetingParticipant: { id: "patient-9", role: "patient" } });
      assert.equal(stranger.statusCode, 404);

      assert.equal(creates, 0);
    }
  );
});

test("a voice note is removed again when its chat message cannot be saved", async () => {
  const deleted = [];
  const originalError = console.error;
  console.error = () => {};
  await withStubs(
    [
      [appointmentModel, "findById", async () => liveAppointment()],
      [voiceNoteModel, "countDocuments", async () => 0],
      [voiceNoteModel, "create", async () => ({ _id: noteId })],
      [voiceNoteModel, "deleteOne", async (filter) => {
        deleted.push(filter);
        return { deletedCount: 1 };
      }],
      [appointmentMessageModel, "create", async () => {
        throw new Error("write failed");
      }],
    ],
    async () => {
      const res = response();
      await uploadVoiceNote(
        {
          params: { appointmentId },
          meetingParticipant: { id: "patient-1", role: "patient" },
          file: { buffer: ogg },
          body: { duration: 3 },
          headers: {},
          app: { get: () => null },
        },
        res
      );
      assert.equal(res.statusCode, 500);
      assert.deepEqual(deleted, [{ _id: noteId }]);
    }
  ).finally(() => {
    console.error = originalError;
  });
});

test("voice notes play only for the appointment's own participants", async () => {
  const finished = {
    ...liveAppointment(),
    bookingSource: "hub",
    hubId: "hub-1",
    isCompleted: true,
    scheduledAt: new Date(Date.now() - 86400000),
  };
  let lastFilter;
  await withStubs(
    [
      [appointmentModel, "findById", async (id) => (id === appointmentId ? finished : null)],
      [doctorModel, "findById", () => ({ select: async () => ({ approvalStatus: "approved" }) })],
      [voiceNoteModel, "findOne", (filter) => {
        lastFilter = filter;
        return {
          select: async (fields) => {
            assert.match(fields, /\+data/);
            return filter._id === noteId
              ? { contentType: "audio/ogg", data: ogg }
              : null;
          },
        };
      }],
    ],
    async () => {
      const play = async (participant, id = noteId) => {
        const res = response();
        await getVoiceNote({ params: { appointmentId, noteId: id }, meetingParticipant: participant }, res);
        return res;
      };

      const patient = await play({ id: "patient-1", role: "patient" });
      assert.equal(patient.statusCode, 200);
      assert.equal(patient.sent, ogg);
      assert.equal(patient.headers["Content-Type"], "audio/ogg");
      assert.equal(patient.headers["Cache-Control"], "private, no-store");
      assert.deepEqual(lastFilter, { _id: noteId, appointmentId });

      const doctor = await play({ id: "doctor-1", role: "doctor" });
      assert.equal(doctor.statusCode, 200);

      const stranger = await play({ id: "doctor-7", role: "doctor" });
      assert.equal(stranger.statusCode, 404);

      const otherNote = await play({ id: "patient-1", role: "patient" }, "64b7f0c2a1b2c3d4e5f6ffff");
      assert.equal(otherNote.statusCode, 404);
      assert.equal(otherNote.body.message, "Voice message not found");

      const badId = await play({ id: "patient-1", role: "patient" }, "not-an-id");
      assert.equal(badId.statusCode, 404);

      // A temporary hub-room token works only while the meeting is open.
      const hubToken = await play({
        id: "patient-1",
        role: "patient",
        meetingScope: "hub-patient",
        appointmentId,
        hubId: "hub-1",
      });
      assert.equal(hubToken.statusCode, 403);
    }
  );
});
