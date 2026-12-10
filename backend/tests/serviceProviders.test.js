import assert from "node:assert/strict";
import test from "node:test";
import serviceProviderModel from "../model/serviceProviderModel.js";
import {
  listServiceProviders,
  saveServiceProvider,
} from "../controllers/serviceProviderController.js";

const createResponse = () => ({
  statusCode: 200,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("public service provider search filters active provider type and ranks by distance", async () => {
  const originalFind = serviceProviderModel.find;
  let query;
  serviceProviderModel.find = (value) => {
    query = value;
    return {
      select() {
        return this;
      },
      lean: async () => [
        {
          _id: "far",
          type: "lab",
          active: true,
          location: { latitude: 34.0, longitude: 72.0 },
        },
        {
          _id: "near",
          type: "lab",
          active: true,
          location: { latitude: 33.9, longitude: 72.0 },
        },
      ],
    };
  };

  try {
    const response = createResponse();
    await listServiceProviders(
      {
        query: {
          type: "lab",
          search: "Test (North)",
          latitude: "33.9",
          longitude: "72",
        },
      },
      response
    );
    assert.equal(response.body.success, true);
    assert.equal(query.active, true);
    assert.equal(query.type, "lab");
    assert.ok(query.$or[0].name.test("Test (North)"));
    assert.equal(response.body.providers[0]._id, "near");
  } finally {
    serviceProviderModel.find = originalFind;
  }
});

test("service provider search rejects invalid coordinates and provider types", async () => {
  const invalidLocation = createResponse();
  await listServiceProviders(
    { query: { latitude: "91", longitude: "0" } },
    invalidLocation
  );
  assert.equal(invalidLocation.statusCode, 400);

  const invalidType = createResponse();
  await listServiceProviders(
    { query: { type: "online-shop" } },
    invalidType
  );
  assert.equal(invalidType.statusCode, 400);
});

test("admin service provider updates retain the selected provider ID and reject unsafe websites", async () => {
  const originalUpdate = serviceProviderModel.findByIdAndUpdate;
  let updatedId;
  serviceProviderModel.findByIdAndUpdate = async (id, providerData) => {
    updatedId = id;
    return { _id: id, ...providerData };
  };
  const providerInput = {
    providerId: "provider-1",
    type: "pharmacy",
    name: "Local pharmacy",
    phone: "+92 300 0000000",
    email: "",
    website: "https://pharmacy.example",
    line1: "Main Road",
    line2: "",
    city: "Lahore",
    region: "Punjab",
    latitude: "31.5",
    longitude: "74.3",
    openingHours: "9 AM to 9 PM",
    services: "Prescription medicines",
  };

  try {
    const response = createResponse();
    await saveServiceProvider({ body: providerInput }, response);
    assert.equal(response.body.success, true);
    assert.equal(updatedId, "provider-1");

    const unsafeResponse = createResponse();
    await saveServiceProvider(
      { body: { ...providerInput, website: "javascript:alert(1)" } },
      unsafeResponse
    );
    assert.equal(unsafeResponse.statusCode, 400);
    assert.equal(unsafeResponse.body.success, false);
  } finally {
    serviceProviderModel.findByIdAndUpdate = originalUpdate;
  }
});
