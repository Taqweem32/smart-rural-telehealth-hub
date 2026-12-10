import { useContext, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import MeetingRoom from "@shared/meeting/MeetingRoom.jsx";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";

// Patient side of an online visit. The screen itself is shared with the staff
// portal (shared/meeting/MeetingRoom.jsx). Hub patients arrive with a
// short-lived, appointment-scoped token in the URL fragment (#access=).
const AppointmentMeeting = () => {
  const { t, tm, language } = useLanguage();
  const { appointmentId } = useParams();
  const navigate = useNavigate();
  const { backendUrl, token } = useContext(AppContext);
  const [hubAccess] = useState(() =>
    new URLSearchParams(window.location.hash.slice(1)).get("access")
  );
  const meetingToken = hubAccess || token;
  const returnPath = hubAccess ? "/" : "/my-appointments";

  useEffect(() => {
    // Keep the temporary hub token out of the address bar and history.
    if (window.location.hash.includes("access=")) {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`
      );
    }
  }, []);

  const authHeaders = useMemo(() => ({ token: meetingToken }), [meetingToken]);
  const socketAuth = useMemo(() => ({ token: meetingToken }), [meetingToken]);

  if (!meetingToken) {
    return <main className="py-8 text-gray-700">{t("Please sign in to join this visit.")}</main>;
  }

  return (
    <MeetingRoom
      appointmentId={appointmentId}
      backendUrl={backendUrl}
      authHeaders={authHeaders}
      socketAuth={socketAuth}
      onExit={() => navigate(returnPath, { replace: true })}
      t={t}
      tm={tm}
      language={language}
    />
  );
};

export default AppointmentMeeting;
