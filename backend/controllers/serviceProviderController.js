import serviceProviderModel from "../model/serviceProviderModel.js";
import { recordAudit } from "../utils/audit.js";

const toRadians = (degrees) => (degrees * Math.PI) / 180;

const distanceInKilometers = (from, to) => {
  const radiusKm = 6371;
  const latitudeDelta = toRadians(to.latitude - from.latitude);
  const longitudeDelta = toRadians(to.longitude - from.longitude);
  const value =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(toRadians(from.latitude)) *
      Math.cos(toRadians(to.latitude)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return radiusKm * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
};

const listServiceProviders = async (req, res) => {
  try {
    const rawLatitude = req.query.latitude;
    const rawLongitude = req.query.longitude;
    const hasLatitude = rawLatitude !== undefined && rawLatitude !== "";
    const hasLongitude = rawLongitude !== undefined && rawLongitude !== "";
    const latitude = hasLatitude ? Number(rawLatitude) : undefined;
    const longitude = hasLongitude ? Number(rawLongitude) : undefined;
    if (
      hasLatitude !== hasLongitude ||
      (hasLatitude &&
        (!Number.isFinite(latitude) ||
          latitude < -90 ||
          latitude > 90 ||
          !Number.isFinite(longitude) ||
          longitude < -180 ||
          longitude > 180))
    ) {
      return res.status(400).json({
        success: false,
        message: "Enter valid location coordinates",
      });
    }

    const query = { active: true };
    const type = typeof req.query.type === "string" ? req.query.type : "";
    if (type && !["pharmacy", "lab"].includes(type)) {
      return res.status(400).json({
        success: false,
        message: "Choose pharmacy or lab",
      });
    }
    if (type) query.type = type;
    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const expression = new RegExp(escaped, "i");
      query.$or = [
        { name: expression },
        { "address.city": expression },
        { "address.region": expression },
        { "address.line1": expression },
        { services: expression },
      ];
    }

    const providers = await serviceProviderModel
      .find(query)
      .select("-__v")
      .lean();
    const results = providers.map((provider) => ({
      ...provider,
      distanceKm: hasLatitude
        ? distanceInKilometers(
            { latitude, longitude },
            provider.location
          )
        : null,
    }));
    if (hasLatitude) {
      results.sort((first, second) => first.distanceKm - second.distanceKm);
    }
    return res.json({ success: true, providers: results });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const listAllServiceProviders = async (_req, res) => {
  try {
    const providers = await serviceProviderModel
      .find({})
      .sort({ createdAt: -1 })
      .lean();
    return res.json({ success: true, providers });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const saveServiceProvider = async (req, res) => {
  try {
    const {
      providerId,
      name,
      type,
      phone,
      email = "",
      website = "",
      line1,
      line2 = "",
      city,
      region = "",
      latitude,
      longitude,
      openingHours,
      services = [],
    } = req.body;
    if (
      typeof name !== "string" ||
      !name.trim() ||
      !["pharmacy", "lab"].includes(type) ||
      typeof phone !== "string" ||
      !phone.trim() ||
      typeof line1 !== "string" ||
      !line1.trim() ||
      typeof city !== "string" ||
      !city.trim() ||
      typeof openingHours !== "string" ||
      !openingHours.trim() ||
      typeof email !== "string" ||
      typeof website !== "string" ||
      typeof line2 !== "string" ||
      typeof region !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Complete the provider name, type, phone, address, and hours",
      });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid contact email",
      });
    }
    const parsedLatitude = Number(latitude);
    const parsedLongitude = Number(longitude);
    if (
      latitude === "" ||
      longitude === "" ||
      !Number.isFinite(parsedLatitude) ||
      parsedLatitude < -90 ||
      parsedLatitude > 90 ||
      !Number.isFinite(parsedLongitude) ||
      parsedLongitude < -180 ||
      parsedLongitude > 180
    ) {
      return res.status(400).json({
        success: false,
        message: "Enter valid provider location coordinates",
      });
    }
    let normalizedWebsite = "";
    if (website.trim()) {
      let parsedWebsite;
      try {
        parsedWebsite = new URL(website.trim());
      } catch {
        return res.status(400).json({
          success: false,
          message: "Enter a valid website URL",
        });
      }
      if (!["https:", "http:"].includes(parsedWebsite.protocol)) {
        return res.status(400).json({
          success: false,
          message: "Website must use HTTP or HTTPS",
        });
      }
      normalizedWebsite = parsedWebsite.toString();
    }

    const providerData = {
      name: name.trim(),
      type,
      phone: phone.trim(),
      email: email.trim().toLowerCase(),
      website: normalizedWebsite,
      address: {
        line1: line1.trim(),
        line2: line2.trim(),
        city: city.trim(),
        region: region.trim(),
      },
      location: {
        latitude: parsedLatitude,
        longitude: parsedLongitude,
      },
      openingHours: openingHours.trim(),
      services: (Array.isArray(services) ? services : String(services).split(","))
        .map((service) => String(service).trim())
        .filter(Boolean)
        .slice(0, 40),
    };
    const provider = providerId
      ? await serviceProviderModel.findByIdAndUpdate(
          providerId,
          providerData,
          { new: true, runValidators: true }
        )
      : await serviceProviderModel.create(providerData);
    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Service provider not found",
      });
    }
    recordAudit(req, {
      actorRole: "admin",
      actorId: req.admin?.id,
      action: providerId ? "provider.update" : "provider.create",
      targetType: "service-provider",
      targetId: provider._id,
    });
    return res.json({
      success: true,
      provider,
      message: providerId
        ? "Service provider updated"
        : "Service provider created",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const setServiceProviderActive = async (req, res) => {
  try {
    const { providerId, active } = req.body;
    if (!providerId || typeof active !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "Choose a provider and valid listing status",
      });
    }
    const provider = await serviceProviderModel.findByIdAndUpdate(
      providerId,
      { active },
      { new: true, runValidators: true }
    );
    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Service provider not found",
      });
    }
    recordAudit(req, {
      actorRole: "admin",
      actorId: req.admin?.id,
      action: "provider.set-active",
      targetType: "service-provider",
      targetId: providerId,
      details: { active },
    });
    return res.json({
      success: true,
      provider,
      message: active ? "Provider listing activated" : "Provider listing paused",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

export {
  listServiceProviders,
  listAllServiceProviders,
  saveServiceProvider,
  setServiceProviderActive,
};
