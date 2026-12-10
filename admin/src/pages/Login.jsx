import { useContext, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AdminContext } from "../context/AdminContext";
import { FaEye, FaEyeSlash } from "react-icons/fa";
import axios from "axios";
import { toast } from "react-toastify";
import { DoctorContext } from "../context/DoctorContext";
import { LanguageSwitcher, useLanguage } from "../i18n.jsx";
import { changePasswordPath, rememberSignInPasswordState } from "../utils/passwordChange.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const Login = () => {
  const { t, tm } = useLanguage();
  const [state, setState] = useState("Admin");
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false); // State for toggling password visibility
  const { setAToken, backendUrl } = useContext(AdminContext);
  const { setDToken } = useContext(DoctorContext);
  const navigate = useNavigate();

  const onSubmitHandler = async (event) => {
    event.preventDefault();
    setLoading(true);
    try {
      if (state === "Admin") {
        const { data } = await axios.post(backendUrl + "/api/admin/login", {
          email,
          password,
        });
        if (data.success) {
          localStorage.setItem("aToken", data.token);
          if (rememberSignInPasswordState(data)) navigate(changePasswordPath);
          await sleep(2000);
          toast.success(tm(data));
          setAToken(data.token);
        } else {
          toast.error(tm(data));
        }
      } else {
        const { data } = await axios.post(backendUrl + "/api/doctor/login", {
          email,
          password,
        });
        if (data.success) {
          localStorage.setItem("dToken", data.token);
          navigate(rememberSignInPasswordState(data) ? changePasswordPath : "/doctor");
          await sleep(2000);
          setDToken(data.token);
        } else {
          toast.error(tm(data));
        }
      }
    } catch (error) {
      console.error(error);
      toast.error(tm(error));
    } finally {
      setLoading(false);
    }
  };

  return (
    <form
      className="relative flex min-h-screen items-center justify-center bg-gradient-to-br from-primary-light via-canvas to-white px-4 py-10"
      onSubmit={(event) => onSubmitHandler(event)}
    >
      <div className="hms-surface flex w-full max-w-md flex-col items-start gap-4 p-6 text-slate-600 sm:p-8">
        <div className="flex w-full justify-end">
          <LanguageSwitcher />
        </div>
        <span className="rounded-full bg-primary-light px-3 py-1 text-xs font-semibold uppercase tracking-[0.12em] text-primary-dark">
          {t("CarePoint portal")}
        </span>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            {t(`${state} login`)}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {t(`Sign in with your ${state.toLowerCase()} credentials.`)}
          </p>
        </div>
        <div className="w-full">
          <label className="text-sm font-medium text-ink" htmlFor="portal-email">
            {t("Email")}
          </label>
          <input
            id="portal-email"
            type="email"
            className="hms-control mt-1 w-full"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </div>
        <div className="w-full relative">
          <label className="text-sm font-medium text-ink" htmlFor="portal-password">
            {t("Password")}
          </label>
          <input
            id="portal-password"
            type={showPassword ? "text" : "password"} // Toggle between text and password
            className="hms-control mt-1 w-full pr-12"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          <button
            aria-label={t(showPassword ? "Hide password" : "Show password")}
            className="absolute right-3 top-8 rounded-lg p-2 text-slate-500 hover:bg-slate-100"
            onClick={() => setShowPassword(!showPassword)} // Toggle the state
            type="button"
          >
            {showPassword ? <FaEyeSlash /> : <FaEye />}
          </button>
        </div>

        <button
          className="hms-button-primary w-full"
          disabled={loading}
        >
          {loading ? (
            <>
              {t("Loading")}
              <div className="h-2 w-2 rounded-full bg-white animate-bounce"></div>
              <div
                className="h-2 w-2 rounded-full bg-white animate-bounce"
                style={{ animationDelay: "0.2s" }}
              ></div>
              <div
                className="h-2 w-2 rounded-full bg-white animate-bounce"
                style={{ animationDelay: "0.4s" }}
              ></div>
            </>
          ) : (
            t("Login")
          )}
        </button>

        {state === "Admin" ? (
          <p className="text-sm text-slate-500">
            {t("Doctor Login?")} {""}
            <button
              className="font-medium text-primary underline underline-offset-4"
              onClick={() => setState("Doctor")}
              type="button"
            >
              {t("Click Here")}
            </button>
          </p>
        ) : (
          <div className="space-y-2 text-sm text-slate-500">
            <p>
              {t("Admin Login?")}{" "}
              <button
                className="font-medium text-primary underline underline-offset-4"
                onClick={() => setState("Admin")}
                type="button"
              >
                {t("Click Here")}
              </button>
            </p>
            <p>
              {t("Are you a doctor without an account?")}{" "}
              <Link
                className="font-medium text-primary underline underline-offset-4"
                to="/doctor-signup"
              >
                {t("Register here")}
              </Link>
            </p>
            <p>
              {t("Are you hub staff?")}{" "}
              <Link
                className="font-medium text-primary underline underline-offset-4"
                to="/hub-login"
              >
                {t("Hub staff login")}
              </Link>
            </p>
            <p>
              {t("Do you work at a laboratory?")}{" "}
              <Link className="font-medium text-primary underline underline-offset-4" to="/lab-login">
                {t("Laboratory staff login")}
              </Link>
            </p>
            <p>
              {t("Do you work at a pharmacy?")}{" "}
              <Link className="font-medium text-primary underline underline-offset-4" to="/pharmacy-login">
                {t("Pharmacy staff login")}
              </Link>
            </p>
          </div>
        )}
        {state === "Admin" && (
          <div className="space-y-1 text-sm text-slate-500">
            <p>
              {t("Are you hub staff?")}{" "}
              <Link
                className="font-medium text-primary underline underline-offset-4"
                to="/hub-login"
              >
                {t("Hub staff login")}
              </Link>
            </p>
            <p>
              {t("Do you work at a laboratory?")}{" "}
              <Link className="font-medium text-primary underline underline-offset-4" to="/lab-login">
                {t("Laboratory staff login")}
              </Link>
            </p>
            <p>
              {t("Do you work at a pharmacy?")}{" "}
              <Link className="font-medium text-primary underline underline-offset-4" to="/pharmacy-login">
                {t("Pharmacy staff login")}
              </Link>
            </p>
          </div>
        )}
      </div>
    </form>
  );
};

export default Login;
