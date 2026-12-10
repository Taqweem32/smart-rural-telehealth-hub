import express from "express";
import authUser from "../middleware/authUser.js";
import authDoctor from "../middleware/authDoctor.js";
import { validate } from "../middleware/validate.js";
import { notificationListQuery, notificationReadBody } from "../validation/schemas.js";
import {
  listDoctorNotifications,
  listMyNotifications,
  markDoctorNotificationsRead,
  markMyNotificationsRead,
} from "../controllers/notificationController.js";

// Phase 7A — mounted at /api/notifications
const notificationRouter = express.Router();

notificationRouter.get(
  "/my",
  authUser,
  validate({ query: notificationListQuery, status: 400 }),
  listMyNotifications
);
notificationRouter.post(
  "/my/read",
  authUser,
  validate({ body: notificationReadBody, status: 400 }),
  markMyNotificationsRead
);
notificationRouter.get(
  "/doctor",
  authDoctor,
  validate({ query: notificationListQuery, status: 400 }),
  listDoctorNotifications
);
notificationRouter.post(
  "/doctor/read",
  authDoctor,
  validate({ body: notificationReadBody, status: 400 }),
  markDoctorNotificationsRead
);

export default notificationRouter;
