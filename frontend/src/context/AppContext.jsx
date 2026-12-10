/* eslint react/prop-types: off */
import { createContext, useCallback, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { useLanguage } from "../i18n.jsx";

export const AppContext = createContext();

const AppContextProvider = (props) => {
  const { tm } = useLanguage();
  const [doctors, setDoctors] = useState([]);
  const [doctorsLoading, setDoctorsLoading] = useState(true);
  const [token, setToken] = useState(localStorage.getItem("token") ?? false);
  const [userData, setUserData] = useState(false);

  const currencySymbol = "PKR";
  const backendUrl = import.meta.env.VITE_BACKEND_URL;

  // Memoized: pages list these in effect dependencies, and a new function on
  // every render made My appointments refetch in a loop.
  const getDoctorsData = useCallback(async () => {
    try {
      const { data } = await axios.get(backendUrl + "/api/doctor/list");
      if (data.success) {
        setDoctors(data.doctors);
      } else {
        console.error(data.message);
        toast(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast(tm(error));
    } finally {
      setDoctorsLoading(false);
    }
  }, [backendUrl, tm]);

  const loadUserProfileData = useCallback(async () => {
    try {
      const { data } = await axios.get(backendUrl + "/api/user/get-profile", {
        headers: { token },
      });
      if (data.success) {
        setUserData(data.userData);
      } else {
        toast(tm(data));
      }
    } catch (error) {
      console.error(error);
      toast(tm(error));
    }
  }, [backendUrl, token, tm]);

  useEffect(() => {
    getDoctorsData();
  }, [getDoctorsData]);

  useEffect(() => {
    if (token) {
      loadUserProfileData();
    } else {
      setUserData(false);
    }
  }, [token, loadUserProfileData]);

  const value = {
    doctors,
    doctorsLoading,
    getDoctorsData,
    currencySymbol,
    token,
    setToken,
    backendUrl,
    userData,
    setUserData,
    loadUserProfileData,
  };

  return (
    <AppContext.Provider value={value}>{props.children}</AppContext.Provider>
  );
};

export default AppContextProvider;
