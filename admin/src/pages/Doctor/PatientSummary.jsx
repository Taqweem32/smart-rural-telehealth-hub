import { Link, useParams } from "react-router-dom";
import { useLanguage } from "../../i18n.jsx";
import PatientSummaryPanel from "../../components/PatientSummaryPanel.jsx";
import HubIntakePanel from "../../components/HubIntakePanel.jsx";
import DoctorHubDocuments from "../../components/DoctorHubDocuments.jsx";
import DoctorLabReports from "../../components/DoctorLabReports.jsx";
import SharedRecordsPanel from "../../components/SharedRecordsPanel.jsx";

// Lets the doctor prepare before a visit: patient-reported health details and
// their own earlier records for this patient.
const PatientSummary = () => {
  const { t } = useLanguage();
  const { appointmentId } = useParams();
  return (
    <main className="w-full max-w-5xl space-y-6 p-4 pb-16 sm:p-6 lg:p-8">
      <Link
        className="inline-flex text-sm font-medium text-primary hover:underline"
        to="/doctor/appointments"
      >
        {t("Back to appointments")}
      </Link>
      <HubIntakePanel appointmentId={appointmentId} />
      <DoctorHubDocuments appointmentId={appointmentId} />
      <DoctorLabReports appointmentId={appointmentId} />
      <PatientSummaryPanel appointmentId={appointmentId} />
      <SharedRecordsPanel appointmentId={appointmentId} />
    </main>
  );
};

export default PatientSummary;
