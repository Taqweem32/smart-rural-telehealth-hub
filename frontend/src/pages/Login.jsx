import { useContext, useEffect, useState } from "react";
import { FaEye, FaEyeSlash } from "react-icons/fa";
import { AppContext } from "../context/AppContext.jsx";
import axios from "axios";
import { toast } from "react-toastify";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useLanguage } from "../i18n.jsx";

const Login = () => {
  const { t, tm } = useLanguage();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [state, setState] = useState(
    searchParams.get("mode") === "signup" ? "Sign Up" : "Login"
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { token, setToken, backendUrl } = useContext(AppContext);

  const onSubmitHandler = async (event) => {
    event.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      if (state === "Sign Up") {
        const { data } = await axios.post(backendUrl + "/api/user/register", {
          name,
          email,
          password,
        });
        if (data.success) {
          localStorage.setItem("token", data.token);
          setToken(data.token);
        } else {
          toast.error(tm(data));
          console.error(data.message);
        }
      } else {
        const { data } = await axios.post(backendUrl + "/api/user/login", {
          email,
          password,
        });
        if (data.success) {
          localStorage.setItem("token", data.token);
          setToken(data.token);
        } else {
          toast.error(tm(data));
          console.error(data.message);
        }
      }
    } catch (error) {
      console.error(error);
      toast.error(t(
        error.response?.data?.message ||
          error.message ||
          "Unable to connect to the server"
      ));
    } finally {
      setIsSubmitting(false);
    }
  };

  useEffect(() => {
    if (token) {
      navigate("/");
    }
  }, [token, navigate]);

  return (
    <form
      className="flex min-h-[75vh] items-center justify-center py-10"
      onSubmit={onSubmitHandler}
    >
      <div className="hms-surface mx-auto flex w-full max-w-md flex-col items-start gap-4 p-6 text-slate-600 sm:p-8">
        <span className="rounded-full bg-primary-light px-3 py-1 text-xs font-semibold uppercase tracking-[0.12em] text-primary-dark">
          CarePoint
        </span>
        <p className="text-2xl font-semibold tracking-tight text-ink">
          {state === "Sign Up" ? t("Create Account") : t("Login")}
        </p>
        <p className="-mt-2 text-sm leading-6 text-slate-500">
          {t("Please login to book appointment")}
        </p>
        {state === "Sign Up" && (
          <div className="w-full">
            <label className="text-sm font-medium text-ink" htmlFor="signup-name">
              {t("Full name")}
            </label>
            <input
              id="signup-name"
              type="text"
              onChange={(e) => setName(e.target.value)}
              value={name}
              className="hms-control mt-1 w-full"
              required
            />
          </div>
        )}
        <div className="w-full">
          <label className="text-sm font-medium text-ink" htmlFor="login-email">
            {t("Email")}
          </label>
          <input
            id="login-email"
            type="email"
            onChange={(e) => setEmail(e.target.value)}
            value={email}
            className="hms-control mt-1 w-full"
            required
          />
        </div>
        <div className="w-full relative">
          <label className="text-sm font-medium text-ink" htmlFor="login-password">
            {t("Password")}
          </label>
          <input
            id="login-password"
            type={showPassword ? "text" : "password"} // Toggle between text and password
            onChange={(e) => setPassword(e.target.value)}
            value={password}
            className="hms-control mt-1 w-full pr-12"
            required
          />
          <button
            type="button"
            aria-label={t(showPassword ? "Hide password" : "Show password")}
            onClick={() => setShowPassword(!showPassword)}
            className="absolute right-3 top-9 rounded-lg p-2 text-lg text-slate-500 hover:bg-slate-100"
          >
            {showPassword ? <FaEyeSlash /> : <FaEye />}
          </button>
        </div>
        <button
          disabled={isSubmitting}
          type="submit"
          className="hms-button-primary w-full"
        >
          {isSubmitting
            ? state === "Sign Up"
              ? t("Creating account...")
              : t("Logging in...")
            : state === "Sign Up"
              ? t("Create Account")
              : t("Login")}
        </button>
        {state === "Sign Up" ? (
          <p className="text-sm text-slate-500">
            {t("Already have an account?")}{" "}
            <button
              className="font-medium text-primary underline underline-offset-4"
              onClick={() => {
                setState("Login");
                setSearchParams({});
              }}
              type="button"
            >
              {t("Login here")}
            </button>
          </p>
        ) : (
          <p className="text-sm text-slate-500">
            {t("Create an new account?")}{" "}
            <button
              className="font-medium text-primary underline underline-offset-4"
              onClick={() => {
                setState("Sign Up");
                setSearchParams({ mode: "signup" });
              }}
              type="button"
            >
              {t("Click here")}
            </button>
          </p>
        )}
      </div>
    </form>
  );
};

export default Login;
