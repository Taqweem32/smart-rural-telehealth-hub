import hubModel from "../model/hubModel.js";
import hubReviewModel from "../model/hubReviewModel.js";

const toRadians = (degrees) => (degrees * Math.PI) / 180;

const distanceInKilometers = (from, to) => {
  const earthRadiusKm = 6371;
  const latitudeDelta = toRadians(to.latitude - from.latitude);
  const longitudeDelta = toRadians(to.longitude - from.longitude);
  const value =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(toRadians(from.latitude)) *
      Math.cos(toRadians(to.latitude)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
};

const listHubs = async (req, res) => {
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
        message: "Enter valid latitude and longitude coordinates",
      });
    }

    const query = { active: true };
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    if (search) {
      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const expression = new RegExp(escapedSearch, "i");
      query.$or = [
        { name: expression },
        { "address.city": expression },
        { "address.region": expression },
        { "address.line1": expression },
        { services: expression },
      ];
    }

    const [hubs, reviewSummaries] = await Promise.all([
      hubModel.find(query).select("-__v").lean(),
      hubReviewModel.aggregate([
        {
          $group: {
            _id: "$hubId",
            ratingAverage: { $avg: "$rating" },
            ratingCount: { $sum: 1 },
          },
        },
      ]),
    ]);
    const reviewSummaryByHub = new Map(
      reviewSummaries.map((summary) => [
        String(summary._id),
        {
          ratingAverage: Number(summary.ratingAverage.toFixed(1)),
          ratingCount: summary.ratingCount,
        },
      ])
    );
    const locatedHubs = hubs.map((hub) => ({
      ...hub,
      ratingAverage: reviewSummaryByHub.get(String(hub._id))?.ratingAverage || null,
      ratingCount: reviewSummaryByHub.get(String(hub._id))?.ratingCount || 0,
      distanceKm: hasLatitude
        ? distanceInKilometers(
            { latitude, longitude },
            hub.location
          )
        : null,
    }));
    if (hasLatitude) {
      locatedHubs.sort((first, second) => first.distanceKm - second.distanceKm);
    }
    return res.json({ success: true, hubs: locatedHubs });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

export { listHubs };
