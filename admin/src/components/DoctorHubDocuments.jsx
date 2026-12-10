/* eslint react/prop-types: off */
import { useContext, useMemo } from "react";
import { DoctorContext } from "../context/DoctorContext.jsx";
import HubDocumentsPanel from "./HubDocumentsPanel.jsx";

// Phase 5B: documents shared at the hub, for the appointment's own doctor.
// Renders nothing for appointments that were not booked through a hub.
const DoctorHubDocuments = ({ appointmentId }) => {
  const { backendUrl, dToken } = useContext(DoctorContext);
  const headers = useMemo(() => ({ dToken }), [dToken]);
  return <HubDocumentsPanel appointmentId={appointmentId} backendUrl={backendUrl} headers={headers} mode="doctor" />;
};

export default DoctorHubDocuments;
