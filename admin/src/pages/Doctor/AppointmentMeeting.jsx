import { useContext, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import MeetingRoom from "@shared/meeting/MeetingRoom.jsx";
import { DoctorContext } from "../../context/DoctorContext.jsx";
import { useLanguage } from "../../i18n.jsx";
import HubIntakePanel from "../../components/HubIntakePanel.jsx";
import DoctorHubDocuments from "../../components/DoctorHubDocuments.jsx";

// Doctor side of an online visit. The screen itself is shared with the
// patient app (shared/meeting/MeetingRoom.jsx).
const AppointmentMeeting = () => {
  const { t, tm, language } = useLanguage();
  const { appointmentId } = useParams();
  const navigate = useNavigate();
  const { backendUrl, dToken } = useContext(DoctorContext);
  const authHeaders = useMemo(() => ({ dToken }), [dToken]);
  const socketAuth = useMemo(() => ({ dtoken: dToken }), [dToken]);

  return (
    <div className="w-full min-w-0 max-w-6xl p-4 sm:p-6">
      <MeetingRoom
        appointmentId={appointmentId}
        backendUrl={backendUrl}
        authHeaders={authHeaders}
        socketAuth={socketAuth}
        onExit={() => navigate("/doctor/appointments", { replace: true })}
        t={t}
        tm={tm}
        language={language}
      />
      {/* Phase 5A: shown only for hub visits; refreshed as the nurse adds vitals. */}
      <div className="mt-4">
        <HubIntakePanel appointmentId={appointmentId} refreshMs={30000} />
        <DoctorHubDocuments appointmentId={appointmentId} />
      </div>
    </div>
  );
};

export default AppointmentMeeting;
