export const symptomOptions = [
  {
    label: "General health concerns or not sure",
    speciality: "General physician",
  },
  { label: "Skin, hair, or nail concerns", speciality: "Dermatologist" },
  { label: "Stomach or digestion concerns", speciality: "Gastroenterologist" },
  {
    label: "Brain, nerves, or recurring headaches",
    speciality: "Neurologist",
  },
  { label: "Women's health concerns", speciality: "Gynecologist" },
  { label: "A child's health concern", speciality: "Pediatricians" },
];

const formatTime = (date) =>
  `${String(date.getHours()).padStart(2, "0")}:${String(
    date.getMinutes()
  ).padStart(2, "0")}`;

const timeToMinutes = (time) => {
  const twentyFourHourTime = time.match(/^(\d{1,2}):(\d{2})$/);
  if (twentyFourHourTime) {
    const hour = Number(twentyFourHourTime[1]);
    const minute = Number(twentyFourHourTime[2]);
    if (hour > 23 || minute > 59) return null;
    return hour * 60 + minute;
  }

  const twelveHourTime = time.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!twelveHourTime) return null;

  const [, hour, minute, meridiem] = twelveHourTime;
  return (
    (Number(hour) % 12 + (meridiem.toUpperCase() === "PM" ? 12 : 0)) * 60 +
    Number(minute)
  );
};

export const normalizeAppointmentTime = (time) => {
  const minutes = timeToMinutes(time);
  if (minutes === null || minutes < 0 || minutes > 1439) return "";
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(
    minutes % 60
  ).padStart(2, "0")}`;
};

export const getAppointmentDates = (startDate = new Date(), days = 20) => {
  const dates = [];
  const today = new Date(
    startDate.getFullYear(),
    startDate.getMonth(),
    startDate.getDate()
  );

  for (let dayOffset = 0; dayOffset < days; dayOffset += 1) {
    const date = new Date(today);
    date.setDate(today.getDate() + dayOffset);
    dates.push({
      date,
      isoDate: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
      slotDate: `${date.getDate()}_${date.getMonth() + 1}_${date.getFullYear()}`,
    });
  }

  return dates;
};

export const getAvailableSlots = (doctor, startDate = new Date()) => {
  const slotsByDay = [];
  const dates = getAppointmentDates(startDate);
  for (const { date, slotDate } of dates) {
    const currentDate = new Date(date);
    currentDate.setHours(0, 0, 0, 0);
    const isToday = date.toDateString() === startDate.toDateString();
    const bookedTimes = doctor.slots_booked?.[slotDate] ?? [];
    const reservedMinutes = doctor.slotReservations?.[slotDate] ?? [];
    const bookedStartMinutes = bookedTimes
      .map(timeToMinutes)
      .filter((minute) => minute !== null);
    const daySlots = [];

    while (currentDate.getHours() < 24) {
      const startMinute = currentDate.getHours() * 60 + currentDate.getMinutes();
      const isBooked = bookedStartMinutes.some(
        (bookedMinute) =>
          startMinute < bookedMinute + 30 && bookedMinute < startMinute + 30
      );
      const isReserved = Array.from(
        { length: 30 },
        (_, minute) => startMinute + minute
      ).some((minute) => reservedMinutes.includes(minute));
      const isInPast = isToday && currentDate <= startDate;

      if (!isBooked && !isReserved && !isInPast) {
        daySlots.push({
          datetime: new Date(currentDate),
          time: formatTime(currentDate),
          slotDate,
        });
      }

      currentDate.setMinutes(currentDate.getMinutes() + 30);
      if (currentDate.getDate() !== date.getDate()) break;
    }

    slotsByDay.push(daySlots);
  }

  return slotsByDay;
};

export const getSlotDateKey = (isoDate) => {
  const [year, month, day] = isoDate.split("-").map(Number);
  return `${day}_${month}_${year}`;
};

export const getIsoDateFromSlotDate = (slotDate) => {
  const [day, month, year] = slotDate.split("_").map(Number);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

export const getMeetingWindowStatus = (appointment, now = Date.now()) => {
  if (
    !appointment ||
    appointment.cancelled ||
    appointment.isCompleted ||
    appointment.approvalStatus !== "approved" ||
    !appointment.payment ||
    !appointment.scheduledAt
  ) {
    return "unavailable";
  }

  const start = new Date(appointment.scheduledAt).getTime();
  if (!Number.isFinite(start)) return "unavailable";
  if (now < start - 10 * 60 * 1000) return "upcoming";
  if (now <= start + 30 * 60 * 1000) return "open";
  return "closed";
};

export const getDistanceKm = (origin, destination) => {
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const latitudeDelta = toRadians(destination.latitude - origin.latitude);
  const longitudeDelta = toRadians(destination.longitude - origin.longitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(toRadians(origin.latitude)) *
      Math.cos(toRadians(destination.latitude)) *
      Math.sin(longitudeDelta / 2) ** 2;

  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
};

const preferenceRank = (preference, doctorValues) => {
  if (preference === "any") return 0;
  if (!doctorValues?.length) return 1;
  return doctorValues.some(
    (value) => value.toLowerCase() === preference.toLowerCase()
  )
    ? 2
    : 0;
};

export const getDoctorMatches = (doctors, answers, patientLocation) => {
  const preferredSpeciality = symptomOptions.find(
    (option) => option.label === answers.problem
  )?.speciality;

  if (!preferredSpeciality) return [];

  return doctors
    .filter((doctor) => doctor.speciality === preferredSpeciality)
    .filter((doctor) => doctor.available)
    .map((doctor) => {
      const availableSlots = getAvailableSlots(doctor)
        .flat()
        .sort((left, right) => left.datetime - right.datetime);
      const doctorLocation = doctor.location;
      const distanceKm =
        patientLocation &&
        Number.isFinite(doctorLocation?.latitude) &&
        Number.isFinite(doctorLocation?.longitude)
          ? getDistanceKm(patientLocation, doctorLocation)
          : null;
      const languages = Array.isArray(doctor.languages)
        ? doctor.languages
        : [];
      const genderValues = doctor.gender ? [doctor.gender] : [];

      return {
        ...doctor,
        availableSlots,
        distanceKm,
        languageRank: preferenceRank(answers.language, languages),
        genderRank: preferenceRank(answers.gender, genderValues),
      };
    })
    .filter((doctor) => doctor.availableSlots.length > 0)
    .sort((left, right) => {
      if (answers.urgency === "soon") {
        const earliestSlotDifference =
          left.availableSlots[0].datetime - right.availableSlots[0].datetime;
        if (earliestSlotDifference !== 0) return earliestSlotDifference;
      }
      if (left.languageRank !== right.languageRank) {
        return right.languageRank - left.languageRank;
      }
      if (left.genderRank !== right.genderRank) {
        return right.genderRank - left.genderRank;
      }
      if (patientLocation) {
        if (left.distanceKm === null && right.distanceKm !== null) return 1;
        if (right.distanceKm === null && left.distanceKm !== null) return -1;
        if (left.distanceKm !== right.distanceKm) {
          return left.distanceKm - right.distanceKm;
        }
      }
      return left.availableSlots[0].datetime - right.availableSlots[0].datetime;
    });
};
