/* eslint react/prop-types: off */
import { createContext, useEffect, useState } from "react";
import axios from "axios";
export const AdminContext = createContext();
import { toast } from "react-toastify";
import { useLanguage } from "../i18n.jsx";

const AdminContextProvider = (props) => {
  const { tm } = useLanguage();
  const [aToken, setAToken] = useState(
    localStorage.getItem("aToken") ? localStorage.getItem("aToken") : ""
  );
  const [doctors, setDoctors] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [dashData, setDashData] = useState(false);
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const getAllDoctors = async () => {
    try {
      const { data } = await axios.post(
        backendUrl + "/api/admin/all-doctors",
        {},
        { headers: { aToken } }
      );
      if (data.success) {
        setDoctors(data.doctors);
      } else {
        console.error(data.message);
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    }
  };
  const changeAvailability = async (docId) => {
    try {
      const { data } = await axios.post(
        backendUrl + "/api/admin/change-availability",
        { docId },
        { headers: { aToken } }
      );
      if (data.success) {
        toast.success(tm(data));
        getAllDoctors();
      } else {
        console.error(data.message);
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    }
  };

  const reviewDoctor = async (docId, status) => {
    try {
      const { data } = await axios.post(
        backendUrl + "/api/admin/review-doctor",
        { docId, status },
        { headers: { aToken } }
      );
      if (data.success) {
        toast.success(tm(data));
        await getAllDoctors();
        return true;
      }
      toast.error(tm(data));
      return false;
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
      return false;
    }
  };

  const updateDoctor = async (formData) => {
    try {
      const { data } = await axios.post(
        backendUrl + "/api/admin/update-doctor",
        formData,
        { headers: { aToken } }
      );
      if (data.success) {
        toast.success(tm(data));
        await getAllDoctors();
        return true;
      }
      toast.error(tm(data));
      return false;
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
      return false;
    }
  };

  const deleteDoctor = async (docId) => {
    try {
      const { data } = await axios.post(
        backendUrl + "/api/admin/delete-doctor",
        { docId },
        { headers: { aToken } }
      );
      if (data.success) {
        toast.success(tm(data));
        await getAllDoctors();
        return true;
      }
      toast.error(tm(data));
      return false;
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
      return false;
    }
  };

  const getAllAppointments = async () => {
    try {
      const { data } = await axios.get(backendUrl + "/api/admin/appointments", {
        headers: { aToken },
      });
      if (data.success) {
        setAppointments(data.appointments);
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    }
  };

  const cancelAppointment = async (appointmentId) => {
    try {
      const { data } = await axios.post(
        backendUrl + "/api/admin/cancel-appointments",
        { appointmentId },
        { headers: { aToken } }
      );
      if (data.success) {
        toast.success(tm(data));
        getAllAppointments();
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    }
  };

  const getDashData = async () => {
    try {
      const { data } = await axios.get(backendUrl + "/api/admin/dashboard", {
        headers: { aToken },
      });
      if (data.success) {
        setDashData(data.dashData);
      } else {
        toast.error(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    }
  };

  // The signed-in administrator, with role and permissions, from /api/admin/me.
  const [adminProfile, setAdminProfile] = useState(null);
  useEffect(() => {
    if (!aToken) {
      setAdminProfile(null);
      return;
    }
    let active = true;
    axios
      .get(backendUrl + "/api/admin/me", { headers: { aToken } })
      .then(({ data }) => {
        if (active && data.success) setAdminProfile(data.admin);
      })
      .catch((error) => console.error(error));
    return () => {
      active = false;
    };
  }, [aToken, backendUrl]);
  const can = (permission) =>
    Boolean(adminProfile?.permissions?.includes(permission));

  const value = {
    aToken,
    setAToken,
    adminProfile,
    can,
    backendUrl,
    doctors,
    setDoctors,
    getAllDoctors,
    changeAvailability,
    reviewDoctor,
    updateDoctor,
    deleteDoctor,
    appointments,
    setAppointments,
    getAllAppointments,
    cancelAppointment,
    getDashData,
    dashData,
  };
  return (
    <AdminContext.Provider value={value}>
      {props.children}
    </AdminContext.Provider>
  );
};

export default AdminContextProvider;
