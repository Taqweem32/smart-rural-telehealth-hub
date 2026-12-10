// Health forum rules and views (patients ask, verified doctors answer).
// Asker identity never leaves the server: no view below includes `userId`.

// Specialities a question can be addressed to (the platform's doctor
// specialities). Empty means "any doctor".
export const forumSpecialities = [
  "General physician",
  "Gynecologist",
  "Dermatologist",
  "Pediatricians",
  "Neurologist",
  "Gastroenterologist",
];

export const forumPageSize = 20;
export const forumDailyQuestionLimit = 5;

// A doctor may answer only when approved (checked by authDoctor) and an
// admin has checked their registration ("Registration checked").
export const doctorCanAnswer = (doctor) =>
  Boolean(doctor) &&
  doctor.approvalStatus !== "pending" &&
  doctor.approvalStatus !== "rejected" &&
  doctor.credentialStatus === "verified";

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Filters shared by the patient and doctor lists.
export const forumListFilter = ({ status, speciality, q } = {}) => {
  const filter = { hiddenAt: { $exists: false }, removedAt: { $exists: false } };
  if (status === "unanswered") filter.answerCount = 0;
  if (status === "answered") filter.answerCount = { $gt: 0 };
  if (speciality) filter.speciality = speciality;
  if (q) filter.title = { $regex: escapeRegex(q), $options: "i" };
  return filter;
};

// A patient may open a question when it is theirs (and not removed) or
// shared with the community (and not hidden or removed).
export const patientCanRead = (question, userId) => {
  if (!question || question.removedAt) return false;
  if (String(question.userId) === String(userId)) return true;
  return question.visibility === "community" && !question.hiddenAt;
};

export const questionView = (question, { viewerUserId } = {}) => {
  const mine = Boolean(viewerUserId) && String(question.userId) === String(viewerUserId);
  return {
    _id: String(question._id),
    title: question.title,
    details: question.details,
    patient: {
      gender: question.patient?.gender,
      age: question.patient?.age,
      askingFor: question.patient?.askingFor,
    },
    speciality: question.speciality || "",
    city: question.city || "",
    answerCount: question.answerCount || 0,
    lastAnsweredAt: question.lastAnsweredAt,
    createdAt: question.createdAt,
    mine,
    // Only the asker sees their own sharing choice and moderation state.
    ...(mine
      ? { visibility: question.visibility, hidden: Boolean(question.hiddenAt) }
      : {}),
  };
};

// Moderators see the moderation state, never the asker.
export const questionViewForAdmin = (question) => ({
  ...questionView(question),
  visibility: question.visibility,
  hidden: Boolean(question.hiddenAt),
  hiddenReason: question.hiddenReason || "",
  removed: Boolean(question.removedAt),
});

export const answerView = (answer, { viewerDoctorId } = {}) => ({
  _id: String(answer._id),
  doctorName: answer.doctorName,
  doctorSpeciality: answer.doctorSpeciality,
  doctorImage: answer.doctorImage,
  body: answer.body,
  createdAt: answer.createdAt,
  ...(viewerDoctorId
    ? {
        mine: String(answer.doctorId) === String(viewerDoctorId),
        hidden: Boolean(answer.hiddenAt),
      }
    : {}),
});

export const answerViewForAdmin = (answer) => ({
  ...answerView(answer),
  doctorId: String(answer.doctorId),
  hidden: Boolean(answer.hiddenAt),
  hiddenReason: answer.hiddenReason || "",
});
