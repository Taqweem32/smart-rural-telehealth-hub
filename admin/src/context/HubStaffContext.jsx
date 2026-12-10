/* eslint react/prop-types: off */
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { useLanguage } from "../i18n.jsx";
import {
  clearOfflineData,
  listOps,
  loadDeskCache,
  offlineStorageAvailable,
  removeOp,
  saveDeskCache,
  saveOp,
} from "../hub/offlineStore.js";
import { newOpId, nextHistoryBase } from "../hub/visitSync.js";

export const HubStaffContext = createContext();

const syncIntervalMs = 30 * 1000;

const HubStaffContextProvider = ({ children }) => {
  const { t, tm } = useLanguage();
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const [hToken, setHTokenState] = useState(
    () => localStorage.getItem("hToken") || ""
  );
  const [hub, setHub] = useState(null);
  const [staff, setStaff] = useState(null);
  const [appointments, setAppointments] = useState([]);
  // Phase 5A offline support.
  const [queue, setQueue] = useState([]);
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const [deskSavedAt, setDeskSavedAt] = useState(null);
  const [usingCachedDesk, setUsingCachedDesk] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const flushing = useRef(false);
  const deskLoaded = useRef(false);

  // Shows the server's copy of one visit right away (the full desk follows).
  const applyServerVisit = useCallback((appointmentId, visit) => {
    if (!visit) return;
    setAppointments((current) =>
      current.map((appointment) =>
        appointment._id === appointmentId ? { ...appointment, hubVisit: visit } : appointment
      )
    );
  }, []);
  const storageReady = offlineStorageAvailable();

  const setHToken = (token) => {
    if (token) localStorage.setItem("hToken", token);
    else localStorage.removeItem("hToken");
    setHTokenState(token || "");
  };

  const refreshQueue = useCallback(async () => {
    if (!storageReady) return [];
    try {
      const entries = await listOps();
      setQueue(entries);
      return entries;
    } catch (error) {
      console.error(error);
      return [];
    }
  }, [storageReady]);

  const getDesk = useCallback(async () => {
    try {
      const { data } = await axios.get(`${backendUrl}/api/hub-staff/desk`, {
        headers: { htoken: hToken },
      });
      if (!data.success) {
        toast.error(tm(data));
        return false;
      }
      deskLoaded.current = true;
      setHub(data.hub);
      setStaff(data.staff);
      setAppointments(data.appointments);
      setOnline(true);
      setUsingCachedDesk(false);
      const savedAt = new Date().toISOString();
      setDeskSavedAt(savedAt);
      if (storageReady) {
        saveDeskCache({
          hub: data.hub,
          staff: data.staff,
          appointments: data.appointments,
          savedAt,
        }).catch((error) => console.error(error));
      }
      return true;
    } catch (error) {
      if (!error.response) {
        // No connection: keep the desk on screen, or show the one saved on
        // this device when the page was opened offline.
        setOnline(false);
        if (deskLoaded.current) return true;
        const cached = storageReady ? await loadDeskCache().catch(() => null) : null;
        if (cached) {
          deskLoaded.current = true;
          setHub(cached.hub);
          setStaff(cached.staff);
          setAppointments(cached.appointments);
          setDeskSavedAt(cached.savedAt);
          setUsingCachedDesk(true);
          return true;
        }
      }
      console.error(error);
      toast.error(t(error.response?.data?.message || error.message));
      return false;
    }
  }, [backendUrl, hToken, storageReady, t, tm]);

  const postOp = useCallback(
    (op) =>
      axios.post(`${backendUrl}/api/hub-staff/visit-ops`, op, {
        headers: { htoken: hToken },
      }),
    [backendUrl, hToken]
  );

  // Sends queued changes in the order they were made. Stops at the first
  // network problem and tries again later; a refused change is kept and
  // marked so staff can see why and discard it.
  const flushQueue = useCallback(async () => {
    if (!storageReady || !hToken || !staff?._id || flushing.current) return;
    flushing.current = true;
    setSyncing(true);
    let reachedServer = false;
    const run = async () => {
      const entries = await listOps();
      for (const entry of entries) {
        if (entry.status !== "pending" || entry.staffId !== staff._id) continue;
        try {
          const { data } = await postOp(entry.op);
          reachedServer = true;
          await removeOp(entry.op.opId);
          applyServerVisit(entry.op.appointmentId, data.visit);
          if (data.success) toast.success(tm(data));
        } catch (error) {
          if (!error.response) {
            setOnline(false);
            break;
          }
          reachedServer = true;
          const status = error.response.status;
          if (status === 401 || status === 429 || status >= 500) break;
          await saveOp({
            ...entry,
            status: status === 409 ? "conflict" : "failed",
            error: error.response.data || { message: error.message },
          });
          applyServerVisit(entry.op.appointmentId, error.response.data?.visit);
          toast.error(tm(error.response.data || { message: error.message }));
        }
      }
    };
    try {
      if (navigator.locks?.request) {
        // One tab at a time sends the queue (the server would ignore repeats anyway).
        await navigator.locks.request("hub-desk-sync", run);
      } else {
        await run();
      }
    } catch (error) {
      console.error(error);
    } finally {
      flushing.current = false;
      setSyncing(false);
      await refreshQueue();
      if (reachedServer) await getDesk();
    }
  }, [applyServerVisit, getDesk, hToken, postOp, refreshQueue, staff?._id, storageReady, tm]);

  // One hub visit change. With offline storage it is queued first (so a
  // dropped connection loses nothing) and sent straight away when online.
  const submitVisitOp = useCallback(
    async (appointment, type, data) => {
      if (!staff?._id) return false;
      const entries = storageReady ? await refreshQueue() : [];
      const op = {
        opId: newOpId(),
        appointmentId: appointment._id,
        type,
        occurredAt: new Date().toISOString(),
        data,
      };
      if (type === "history") {
        op.baseVersion = nextHistoryBase(appointment.hubVisit, entries, appointment._id);
      }
      if (storageReady) {
        try {
          await saveOp({ op, staffId: staff._id, status: "pending", createdAt: Date.now() });
          await refreshQueue();
          if (navigator.onLine !== false) flushQueue();
          else toast.info(t("Saved on this device. It will be sent when the connection returns."));
          return true;
        } catch (error) {
          console.error(error);
        }
      }
      // No offline storage (e.g. not a secure context): send directly.
      try {
        const { data: result } = await postOp(op);
        toast.success(tm(result));
        await getDesk();
        return true;
      } catch (error) {
        console.error(error);
        toast.error(error.response ? tm(error.response.data) : t("No connection. This change was not saved."));
        return false;
      }
    },
    [flushQueue, getDesk, postOp, refreshQueue, staff?._id, storageReady, t, tm]
  );

  const discardQueuedOp = useCallback(
    async (opId) => {
      await removeOp(opId);
      await refreshQueue();
    },
    [refreshQueue]
  );

  const clearDeviceData = useCallback(async () => {
    if (!storageReady) return;
    try {
      await clearOfflineData();
    } catch (error) {
      console.error(error);
    }
    setQueue([]);
  }, [storageReady]);

  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
      flushQueue();
    };
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, [flushQueue]);

  useEffect(() => {
    if (hToken) refreshQueue();
  }, [hToken, refreshQueue]);

  const hasPending = queue.some(
    (entry) => entry.status === "pending" && entry.staffId === staff?._id
  );
  useEffect(() => {
    if (!hasPending) return undefined;
    flushQueue();
    const timer = setInterval(flushQueue, syncIntervalMs);
    return () => clearInterval(timer);
  }, [hasPending, flushQueue]);

  const recordCashPayment = useCallback(async (appointmentId) => {
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/hub-staff/appointments/record-cash`,
        { appointmentId },
        { headers: { htoken: hToken } }
      );
      if (!data.success) {
        toast.error(tm(data));
        return false;
      }
      toast.success(tm(data));
      await getDesk();
      return true;
    } catch (error) {
      console.error(error);
      toast.error(t(error.response?.data?.message || error.message));
      return false;
    }
  }, [backendUrl, getDesk, hToken, t, tm]);

  const bookAppointment = useCallback(async (booking) => {
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/hub-staff/appointments`,
        booking,
        { headers: { htoken: hToken } }
      );
      if (!data.success) {
        toast.error(tm(data));
        return false;
      }
      toast.success(tm(data));
      await getDesk();
      return true;
    } catch (error) {
      console.error(error);
      toast.error(t(error.response?.data?.message || error.message));
      return false;
    }
  }, [backendUrl, getDesk, hToken, t, tm]);

  const getPatientRoomToken = useCallback(async (appointmentId) => {
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/hub-staff/appointments/patient-room`,
        { appointmentId },
        { headers: { htoken: hToken } }
      );
      if (!data.success) {
        toast.error(tm(data));
        return null;
      }
      return data.accessToken;
    } catch (error) {
      console.error(error);
      toast.error(t(error.response?.data?.message || error.message));
      return null;
    }
  }, [backendUrl, hToken, t, tm]);

  const submitReview = useCallback(async (review) => {
    try {
      const { data } = await axios.post(
        `${backendUrl}/api/hub-staff/appointments/review`,
        review,
        { headers: { htoken: hToken } }
      );
      if (!data.success) {
        toast.error(tm(data));
        return false;
      }
      toast.success(tm(data));
      await getDesk();
      return true;
    } catch (error) {
      console.error(error);
      toast.error(t(error.response?.data?.message || error.message));
      return false;
    }
  }, [backendUrl, getDesk, hToken, t, tm]);

  const value = useMemo(
    () => ({
      hToken,
      setHToken,
      backendUrl,
      hub,
      staff,
      appointments,
      getDesk,
      bookAppointment,
      recordCashPayment,
      getPatientRoomToken,
      submitReview,
      queue,
      online,
      syncing,
      deskSavedAt,
      usingCachedDesk,
      storageReady,
      submitVisitOp,
      discardQueuedOp,
      flushQueue,
      clearDeviceData,
    }),
    [
      hToken,
      backendUrl,
      hub,
      staff,
      appointments,
      getDesk,
      bookAppointment,
      recordCashPayment,
      getPatientRoomToken,
      submitReview,
      queue,
      online,
      syncing,
      deskSavedAt,
      usingCachedDesk,
      storageReady,
      submitVisitOp,
      discardQueuedOp,
      flushQueue,
      clearDeviceData,
    ]
  );

  return (
    <HubStaffContext.Provider value={value}>
      {children}
    </HubStaffContext.Provider>
  );
};

export default HubStaffContextProvider;
