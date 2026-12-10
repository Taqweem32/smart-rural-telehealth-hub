import express from "express";
import {
  listServiceProviders,
} from "../controllers/serviceProviderController.js";

const serviceProviderRouter = express.Router();

serviceProviderRouter.get("/list", listServiceProviders);

export default serviceProviderRouter;
