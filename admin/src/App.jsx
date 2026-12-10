import { useContext } from "react";
import Login from "./pages/Login";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import { AdminContext } from "./context/AdminContext";
import Navbar from "./components/Navbar";
import Sidebar from "./components/Sidebar";
import { Route, Routes } from "react-router-dom";
import Dashbaord from "./pages/Admin/Dashboard.jsx";
import AllAppointments from "./pages/Admin/AllAppointments.jsx";
import AddDoctor from "./pages/Admin/AddDoctor.jsx";
import DoctorsList from "./pages/Admin/DoctorsList.jsx";
import { DoctorContext } from "./context/DoctorContext.jsx";
import DoctorDashboard from "./pages/Doctor/DoctorDashboard.jsx";
import DoctorAppointments from "./pages/Doctor/DoctorAppointments.jsx";
import DoctorProfile from "./pages/Doctor/DoctorProfile.jsx";
import AppointmentMeeting from "./pages/Doctor/AppointmentMeeting.jsx";
import AppointmentHistory from "./pages/Doctor/AppointmentHistory.jsx";
import Hubs from "./pages/Admin/Hubs.jsx";
import HubOperations from "./pages/Admin/HubOperations.jsx";
import ServiceProviders from "./pages/Admin/ServiceProviders.jsx";
import ClinicalRecord from "./pages/Doctor/ClinicalRecord.jsx";
import HubStaffLogin from "./pages/HubStaffLogin.jsx";
import HubStaffDesk from "./pages/HubStaffDesk.jsx";
import { HubStaffContext } from "./context/HubStaffContext.jsx";
import { Navigate } from "react-router-dom";
import PatientSummary from "./pages/Doctor/PatientSummary.jsx";
import Reviews from "./pages/Admin/Reviews.jsx";
import ForumModeration from "./pages/Admin/ForumModeration.jsx";
import ForumQuestions from "./pages/Doctor/ForumQuestions.jsx";
import ForumAnswer from "./pages/Doctor/ForumAnswer.jsx";
import AdminAccounts from "./pages/Admin/AdminAccounts.jsx";
import AuditLog from "./pages/Admin/AuditLog.jsx";
import Payments from "./pages/Admin/Payments.jsx";
import Analytics from "./pages/Admin/Analytics.jsx";
import AssistantAdmin from "./pages/Admin/AssistantAdmin.jsx";
import ChangePassword from "./pages/ChangePassword.jsx";
import AccountLookup from "./pages/Admin/AccountLookup.jsx";
import DoctorEarnings from "./pages/Doctor/DoctorEarnings.jsx";
import DoctorSchedule from "./pages/Doctor/DoctorSchedule.jsx";
import LabStaffLogin from "./pages/LabStaffLogin.jsx";
import LabDesk from "./pages/LabDesk.jsx";
import { LabStaffContext } from "./context/LabStaffContext.jsx";
import PharmacyStaffLogin from "./pages/PharmacyStaffLogin.jsx";
import PharmacyDesk from "./pages/PharmacyDesk.jsx";
import { PharmacyStaffContext } from "./context/PharmacyStaffContext.jsx";

const App = () => {
  const { aToken, adminProfile, can } = useContext(AdminContext);
  // An assistant reviewer has no dashboard; their home is the assistant page.
  const assistantHome = aToken && adminProfile && !can("dashboard:read") && can("assistant:read");
  const { dToken } = useContext(DoctorContext);
  const { hToken } = useContext(HubStaffContext);
  const { lToken } = useContext(LabStaffContext);
  const { phToken } = useContext(PharmacyStaffContext);
  return aToken || dToken ? (
    <div className="min-h-screen bg-canvas">
      <ToastContainer />
      <Navbar />
      <div className="flex min-h-[calc(100vh-72px)] items-start">
        <Sidebar />
        <div className="min-w-0 flex-1">
          <Routes>
          {/* Admin Routes */}
          <Route path="/" element={assistantHome ? <Navigate to="/assistant" replace /> : <Dashbaord />} />
          <Route path="/all-appointments" element={<AllAppointments />} />
          <Route path="/doctors-list" element={<DoctorsList />} />
          {aToken && <Route path="/hubs" element={<Hubs />} />}
          {aToken && <Route path="/hub-operations" element={<HubOperations />} />}
          {aToken && (
            <Route
              path="/service-providers"
              element={<ServiceProviders />}
            />
          )}
          {aToken && <Route path="/reviews" element={<Reviews />} />}
          {aToken && <Route path="/forum" element={<ForumModeration />} />}
          {aToken && <Route path="/admin-accounts" element={<AdminAccounts />} />}
          {aToken && <Route path="/audit-log" element={<AuditLog />} />}
          {aToken && <Route path="/payments" element={<Payments />} />}
          {aToken && <Route path="/analytics" element={<Analytics />} />}
          {aToken && <Route path="/accounts" element={<AccountLookup />} />}
          {aToken && <Route path="/assistant" element={<AssistantAdmin />} />}

          <Route path="/change-password" element={<ChangePassword />} />

          {/* Doctor Routes */}
          <Route path="/doctor" element={<DoctorDashboard />} />
          <Route path="/doctor/appointments" element={<DoctorAppointments />} />
          <Route path="/doctor/profile" element={<DoctorProfile />} />
          <Route path="/doctor/earnings" element={<DoctorEarnings />} />
          <Route path="/doctor/schedule" element={<DoctorSchedule />} />
          <Route path="/doctor/forum" element={<ForumQuestions />} />
          <Route path="/doctor/forum/:questionId" element={<ForumAnswer />} />
          <Route
            path="/doctor/meeting/:appointmentId"
            element={<AppointmentMeeting />}
          />
          <Route
            path="/doctor/appointments/:appointmentId/history"
            element={<AppointmentHistory />}
          />
          <Route
            path="/doctor/appointments/:appointmentId/record"
            element={<ClinicalRecord />}
          />
          <Route
            path="/doctor/appointments/:appointmentId/patient"
            element={<PatientSummary />}
          />
          </Routes>
        </div>
      </div>
    </div>
  ) : hToken ? (
    <div className="min-h-screen bg-canvas">
      <ToastContainer />
      <Navbar />
      <div className="flex min-h-[calc(100vh-72px)] items-start">
        <Sidebar />
        <div className="min-w-0 flex-1">
          <Routes>
            <Route path="/hub-desk" element={<HubStaffDesk />} />
            <Route path="/change-password" element={<ChangePassword />} />
            <Route path="*" element={<Navigate to="/hub-desk" replace />} />
          </Routes>
        </div>
      </div>
    </div>
  ) : lToken ? (
    <div className="min-h-screen bg-canvas">
      <ToastContainer />
      <Navbar />
      <div className="flex min-h-[calc(100vh-72px)] items-start">
        <Sidebar />
        <div className="min-w-0 flex-1">
          <Routes>
            <Route path="/lab-desk" element={<LabDesk />} />
            <Route path="/change-password" element={<ChangePassword />} />
            <Route path="*" element={<Navigate to="/lab-desk" replace />} />
          </Routes>
        </div>
      </div>
    </div>
  ) : phToken ? (
    <div className="min-h-screen bg-canvas">
      <ToastContainer />
      <Navbar />
      <div className="flex min-h-[calc(100vh-72px)] items-start">
        <Sidebar />
        <div className="min-w-0 flex-1">
          <Routes>
            <Route path="/pharmacy-desk" element={<PharmacyDesk />} />
            <Route path="/change-password" element={<ChangePassword />} />
            <Route path="*" element={<Navigate to="/pharmacy-desk" replace />} />
          </Routes>
        </div>
      </div>
    </div>
  ) : (
    <>
      <ToastContainer />
      <Routes>
        <Route path="/hub-login" element={<HubStaffLogin />} />
        <Route path="/lab-login" element={<LabStaffLogin />} />
        <Route path="/pharmacy-login" element={<PharmacyStaffLogin />} />
        <Route path="/doctor-signup" element={<AddDoctor />} />
        <Route path="*" element={<Login />} />
      </Routes>
    </>
  );
};

export default App;
