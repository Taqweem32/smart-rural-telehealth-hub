import { Route, Routes } from "react-router-dom";
import Home from "./pages/Home.jsx";
import About from "./pages/About.jsx";
import Doctors from "./pages/Doctors.jsx";
import MyAppointments from "./pages/MyAppointments.jsx";
import MyProfile from "./pages/MyProfile.jsx";
import ChangePassword from "./pages/ChangePassword.jsx";
import Login from "./pages/Login.jsx";
import Contact from "./pages/Contact.jsx";
import Appointments from "./pages/Appointments.jsx";
import DoctorMatch from "./pages/DoctorMatch.jsx";
import AppointmentMeeting from "./components/AppointmentMeeting.jsx";
import HubFinder from "./pages/HubFinder.jsx";
import AppointmentHistory from "./pages/AppointmentHistory.jsx";
import CareRecord from "./pages/CareRecord.jsx";
import LabTests from "./pages/LabTests.jsx";
import MyLabTests from "./pages/MyLabTests.jsx";
import Medicines from "./pages/Medicines.jsx";
import MyMedicineOrders from "./pages/MyMedicineOrders.jsx";
import ShareRecords from "./pages/ShareRecords.jsx";
import RecordSharing from "./pages/RecordSharing.jsx";
import HealthForum from "./pages/HealthForum.jsx";
import AskQuestion from "./pages/AskQuestion.jsx";
import ForumQuestion from "./pages/ForumQuestion.jsx";
import Assistant from "./pages/Assistant.jsx";
import AssistantWidget from "./components/assistant/AssistantWidget.jsx";
import Navbar from "./components/Navbar.jsx";
import Footer from "./components/Footer.jsx";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";

const App = () => {
  return (
    <div className="text-slate-700">
      <ToastContainer />
      <Navbar />
      <div className="mx-4 sm:mx-[10%]">
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/doctors" element={<Doctors />} />
        <Route path="/doctors/:speciality" element={<Doctors />} />
        <Route path="/find-doctor" element={<DoctorMatch />} />
        <Route path="/hubs" element={<HubFinder />} />
        <Route path="/care-services" element={<CareRecord />} />
        <Route path="/lab-tests" element={<LabTests />} />
        <Route path="/my-lab-tests" element={<MyLabTests />} />
        <Route path="/medicines" element={<Medicines />} />
        <Route path="/my-medicine-orders" element={<MyMedicineOrders />} />
        <Route path="/login" element={<Login />} />
        <Route path="/about" element={<About />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/my-profile" element={<MyProfile />} />
        <Route path="/change-password" element={<ChangePassword />} />
        <Route path="/my-appointments" element={<MyAppointments />} />
        <Route
          path="/my-appointments/:appointmentId/history"
          element={<AppointmentHistory />}
        />
        <Route
          path="/my-appointments/:appointmentId/care-record"
          element={<CareRecord />}
        />
        <Route
          path="/my-appointments/:appointmentId/share-records"
          element={<ShareRecords />}
        />
        <Route path="/record-sharing" element={<RecordSharing />} />
        <Route path="/health-forum" element={<HealthForum />} />
        <Route path="/health-forum/ask" element={<AskQuestion />} />
        <Route path="/health-forum/questions/:questionId" element={<ForumQuestion />} />
        <Route path="/assistant" element={<Assistant />} />
        <Route path="/appointment/:docId" element={<Appointments />} />
        <Route
          path="/meeting/:appointmentId"
          element={<AppointmentMeeting />}
        />
      </Routes>
      <Footer />
      </div>
      <AssistantWidget />
    </div>
  );
};

export default App;
