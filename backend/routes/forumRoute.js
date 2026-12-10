import express from "express";
import authUser from "../middleware/authUser.js";
import { validate } from "../middleware/validate.js";
import {
  forumListQuery,
  forumQuestionBody,
  forumQuestionIdBody,
} from "../validation/schemas.js";
import {
  createForumQuestion,
  getForumQuestion,
  listForumQuestions,
  listMyForumQuestions,
  removeMyForumQuestion,
} from "../controllers/healthForumController.js";

// Health forum for signed-in patients. Questions are never public on the
// open web: every route needs a patient session.
const forumRouter = express.Router();

forumRouter.get("/questions", authUser, validate({ query: forumListQuery }), listForumQuestions);
forumRouter.get("/questions/mine", authUser, validate({ query: forumListQuery }), listMyForumQuestions);
forumRouter.get("/questions/:questionId", authUser, getForumQuestion);
forumRouter.post("/questions", authUser, validate({ body: forumQuestionBody }), createForumQuestion);
forumRouter.post(
  "/questions/remove",
  authUser,
  validate({ body: forumQuestionIdBody }),
  removeMyForumQuestion
);

export default forumRouter;
