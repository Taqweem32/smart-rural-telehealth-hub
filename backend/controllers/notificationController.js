import notificationModel from "../model/notificationModel.js";
import { notificationChannelStatus } from "../utils/notifications.js";

// Phase 7A. The signed-in patient or doctor reads only their own
// notifications; the recipient comes from the auth middleware, never the
// request body.
const recipientFor = (role) => (req) =>
  role === "doctor"
    ? { recipientRole: "doctor", recipientId: String(req.doctorId) }
    : { recipientRole: "user", recipientId: String(req.userId) };

const toView = (item) => ({
  _id: item._id,
  type: item.type,
  params: item.params || {},
  link: item.link || "",
  read: Boolean(item.readAt),
  createdAt: item.createdAt,
});

const listFor = (role) => async (req, res) => {
  try {
    const recipient = recipientFor(role)(req);
    const { before, limit } = req.validQuery;
    const filter = {
      ...recipient,
      ...(before ? { createdAt: { $lt: new Date(before) } } : {}),
    };
    const [items, unread] = await Promise.all([
      notificationModel.find(filter).sort({ createdAt: -1 }).limit(limit + 1),
      notificationModel.countDocuments({ ...recipient, readAt: { $exists: false } }),
    ]);
    res.json({
      success: true,
      notifications: items.slice(0, limit).map(toView),
      hasMore: items.length > limit,
      unread,
      channels: notificationChannelStatus(),
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

const markReadFor = (role) => async (req, res) => {
  try {
    const recipient = recipientFor(role)(req);
    const { ids, all } = req.body;
    const filter = {
      ...recipient,
      readAt: { $exists: false },
      ...(all === true ? {} : { _id: { $in: ids } }),
    };
    await notificationModel.updateMany(filter, { $set: { readAt: new Date() } });
    const unread = await notificationModel.countDocuments({
      ...recipient,
      readAt: { $exists: false },
    });
    res.json({ success: true, message: "Notifications marked as read", unread });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "An unexpected server error occurred" });
  }
};

export const listMyNotifications = listFor("user");
export const markMyNotificationsRead = markReadFor("user");
export const listDoctorNotifications = listFor("doctor");
export const markDoctorNotificationsRead = markReadFor("doctor");
