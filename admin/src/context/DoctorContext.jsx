/* eslint react/prop-types: off */
import { createContext, useCallback, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { useLanguage } from "../i18n.jsx";

export const DoctorContext = createContext();

const DoctorContextProvider = (props) => {
  const { tm } = useLanguage();
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const [dToken, setDToken] = useState(
    localStorage.getItem("dToken") ? localStorage.getItem("dToken") : ""
  );
  const [dashData, setDashData] = useState(false);
  const [appointments, setAppointments] = useState([]);
  const [profileData, setProfileData] = useState(false);
  const [approvingAppointmentId, setApprovingAppointmentId] = useState(null);

  const getAppointments = useCallback(async () => {
    try {
      const { data } = await axios.get(
        backendUrl + "/api/doctor/appointments",
        { headers: { dToken } }
      );
      if (data.success) {
        setAppointments(data.appointments);
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.log(error);
      toast.error(tm(error));
    }
  }, [backendUrl, dToken, tm]);

  const completeAppointment = async (appointmentId) => {
    try {
      const { data } = await axios.post(
        backendUrl + "/api/doctor/complete-appointment",
        { appointmentId },
        { headers: { dToken } }
      );
      if (data.success) {
        toast.success(tm(data));
        getAppointments();
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(error.message);
    }
  };

  const approveAppointment = async (appointmentId) => {
    setApprovingAppointmentId(appointmentId);
    try {
      const { data } = await axios.post(
        backendUrl + "/api/doctor/approve-appointment",
        { appointmentId },
        { headers: { dToken } }
      );
      if (data.success) {
        const updateApproved = (appointment) =>
          appointment._id === appointmentId
            ? { ...appointment, approvalStatus: "approved" }
            : appointment;
        setAppointments((current) => current.map(updateApproved));
        setDashData((current) =>
          current
            ? {
                ...current,
                latestAppointments:
                  current.latestAppointments?.map(updateApproved) ?? [],
              }
            : current
        );
        toast.success(tm(data));
        await Promise.all([getAppointments(), getDashData()]);
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    } finally {
      setApprovingAppointmentId(null);
    }
  };

  const cancelAppointment = async (appointmentId) => {
    try {
      const { data } = await axios.post(
        backendUrl + "/api/doctor/cancel-appointment",
        { appointmentId },
        { headers: { dToken } }
      );
      if (data.success) {
        toast.success(tm(data));
        getAppointments();
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.log(error);
      toast.error(tm(error));
    }
  };

  // Phase 4A: "patient did not attend" and cash taken at the clinic.
  const postAppointmentAction = async (path, appointmentId) => {
    try {
      const { data } = await axios.post(
        backendUrl + path,
        { appointmentId },
        { headers: { dToken } }
      );
      if (data.success) {
        toast.success(tm(data));
        getAppointments();
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    }
  };
  const markNoShow = (appointmentId) =>
    postAppointmentAction("/api/doctor/mark-no-show", appointmentId);
  const recordClinicPayment = (appointmentId) =>
    postAppointmentAction("/api/doctor/clinic-payment", appointmentId);

  const getDashData = useCallback(async () => {
    try {
      const { data } = await axios.get(backendUrl + "/api/doctor/dashboard", {
        headers: { dToken },
      });
      if (data.success) {
        setDashData(data.dashData);
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.log(error);
      toast.error(tm(error));
    }
  }, [backendUrl, dToken, tm]);

  const getProfileData = async () => {
    try {
      const { data } = await axios.get(backendUrl + "/api/doctor/profile", {
        headers: { dToken },
      });
      if (data.success) {
        setProfileData(data.profileData);
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.log(error);
      toast.error(tm(error));
    }
  };

  const value = {
    backendUrl,
    dToken,
    setDToken,
    appointments,
    setAppointments,
    getAppointments,
    completeAppointment,
    approveAppointment,
    approvingAppointmentId,
    cancelAppointment,
    markNoShow,
    recordClinicPayment,
    dashData,
    setDashData,
    getDashData,
    profileData,
    setProfileData,
    getProfileData,
  };
  return (
    <DoctorContext.Provider value={value}>
      {props.children}
    </DoctorContext.Provider>
  );
};

export default DoctorContextProvider;
