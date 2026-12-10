import express from "express";
import { listHubs } from "../controllers/hubController.js";

const hubRouter = express.Router();

hubRouter.get("/list", listHubs);

export default hubRouter;
